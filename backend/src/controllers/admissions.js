const { withTransaction } = require('../config/db');
const {
  Encounter, Consultation, Admission, Room, nextSeq,
} = require('../models');
const {
  AppError, wrap, str, isDate, money, dateKey, findOr404, admissionCode,
} = require('../utils/helpers');
const { audit } = require('../services/audit');
const billing = require('../services/billing');

// ---------- Rooms ----------
exports.rooms = wrap(async (req, res) => {
  const [rooms, adms] = await Promise.all([
    Room.find().sort({ room_no: 1 }),
    Admission.find({ status: 'ADMITTED' }).populate('patient'),
  ]);
  const byRoom = new Map(adms.map((a) => [String(a.room), a]));
  res.json(rooms.map((r) => {
    const a = byRoom.get(String(r._id));
    return {
      ...r.toJSON(),
      patient: a ? { id: a.patient.id, patient_code: a.patient.patient_code, full_name: a.patient.full_name } : null,
      admission_id: a ? a.id : null,
    };
  }));
});

function roomBody(b, partial = false) {
  const out = {};
  if (!partial || b.room_no !== undefined) {
    out.room_no = str(b.room_no);
    if (!out.room_no) throw new AppError(400, 'Please enter the room number.', 'VALIDATION');
  }
  if (!partial || b.rate !== undefined) {
    out.rate = Number(b.rate);
    if (!Number.isFinite(out.rate) || out.rate < 0) throw new AppError(400, 'Please enter a valid daily rate.', 'VALIDATION');
  }
  if (!partial || b.ac !== undefined) {
    if (!['AC', 'Non-AC'].includes(b.ac)) throw new AppError(400, 'Please select AC or Non-AC.', 'VALIDATION');
    out.ac = b.ac;
  }
  if (b.room_type !== undefined) out.room_type = str(b.room_type) || 'General';
  return out;
}

exports.createRoom = wrap(async (req, res) => {
  const data = roomBody(req.body || {});
  if (await Room.exists({ room_no: data.room_no })) throw new AppError(409, `Room ${data.room_no} already exists.`, 'DUPLICATE_ROOM');
  const room = await Room.create(data);
  await audit(req.user, 'Added room', room.room_no);
  res.status(201).json(room);
});

exports.updateRoom = wrap(async (req, res) => {
  const room = await findOr404(Room, req.params.id, 'Room');
  const b = req.body || {};
  if (b.status !== undefined) {
    if (!['AVAILABLE', 'MAINTENANCE'].includes(b.status)) throw new AppError(400, 'Status can be set to Available or Maintenance only.', 'VALIDATION');
    if (room.status === 'OCCUPIED') throw new AppError(409, `Room ${room.room_no} is occupied and cannot be changed.`, 'ROOM_OCCUPIED');
    room.status = b.status;
  }
  room.set(roomBody(b, true));
  await room.save();
  await audit(req.user, 'Updated room', room.room_no);
  res.json(room);
});

// ---------- Admissions ----------
async function describe(adm) {
  await adm.populate([{ path: 'patient' }, { path: 'room' }, { path: 'encounter', populate: { path: 'doctor', populate: 'user' } }]);
  const stay = billing.roomStay(adm);
  const consult = await Consultation.findOne({ encounter: adm.encounter._id });
  return {
    ...adm.toJSON(),
    doctor_name: adm.encounter.doctor.user.full_name,
    diagnosis: consult?.diagnosis || '',
    length_of_stay: stay.days,
    room_charges: stay.amount,
  };
}

// Patients the doctor has asked to admit, waiting at the counter.
exports.requests = wrap(async (req, res) => {
  const encs = await Encounter.find({ status: 'COMPLETED', admission_requested: true })
    .populate('patient').populate({ path: 'doctor', populate: 'user' });
  const cons = await Consultation.find({ encounter: { $in: encs.map((e) => e._id) } });
  const dx = new Map(cons.map((c) => [String(c.encounter), c.diagnosis]));
  res.json(encs.map((e) => ({
    encounter_id: e.id, patient: { id: e.patient.id, patient_code: e.patient.patient_code, full_name: e.patient.full_name },
    doctor_name: e.doctor.user.full_name, diagnosis: dx.get(String(e._id)) || '', requested_at: e.updated_at,
  })));
});

exports.current = wrap(async (req, res) => {
  const adms = await Admission.find({ status: 'ADMITTED' }).sort({ admitted_at: -1 });
  res.json(await Promise.all(adms.map(describe)));
});

exports.get = wrap(async (req, res) => {
  const adm = await findOr404(Admission, req.params.id, 'Admission');
  await billing.syncRoomCharge(adm.encounter);
  const bill = await billing.summary(adm.encounter);
  res.json({ ...(await describe(adm)), bill });
});

exports.create = wrap(async (req, res) => {
  const b = req.body || {};
  const enc = await findOr404(Encounter, b.encounter_id, 'Visit');
  if (enc.status !== 'COMPLETED' || !enc.admission_requested) {
    throw new AppError(409, 'This patient has no admission request from the doctor.', 'NOT_REQUESTED');
  }
  if (await Admission.exists({ encounter: enc._id })) throw new AppError(409, 'This patient is already admitted.', 'ALREADY_ADMITTED');
  const room = await findOr404(Room, b.room_id, 'Room');

  const admittedAt = b.admitted_at ? new Date(b.admitted_at) : new Date();
  if (Number.isNaN(admittedAt.getTime())) throw new AppError(400, 'Please enter a valid admission date.', 'VALIDATION');
  const expected = str(b.expected_discharge);
  if (expected && (!isDate(expected) || expected < dateKey(admittedAt))) {
    throw new AppError(400, 'Expected discharge date cannot be before the admission date.', 'VALIDATION');
  }
  const rate = b.daily_rate === undefined || b.daily_rate === '' ? room.rate : Number(b.daily_rate);
  if (!Number.isFinite(rate) || rate < 0) throw new AppError(400, 'Please enter a valid daily room charge.', 'VALIDATION');
  const charges = (Array.isArray(b.charges) ? b.charges : []).filter((c) => str(c.description) || Number(c.amount));
  charges.forEach((c) => {
    if (!str(c.description) || !(Number(c.amount) > 0)) throw new AppError(400, 'Each additional charge needs a description and an amount.', 'VALIDATION');
  });

  let reserved = false;
  try {
    const adm = await withTransaction(async (session) => {
      // Atomic reservation: only succeeds if the room is still AVAILABLE.
      const got = await Room.findOneAndUpdate({ _id: room._id, status: 'AVAILABLE' }, { status: 'OCCUPIED' }, { new: true, session });
      if (!got) throw new AppError(409, `Room ${room.room_no} is not available. Please choose another room.`, 'ROOM_OCCUPIED');
      reserved = true;
      const n = await nextSeq('admission', session);
      const a = await new Admission({
        admission_code: admissionCode(n), patient: enc.patient, encounter: enc._id, room: room._id,
        daily_rate: money(rate), admitted_at: admittedAt, expected_discharge: expected || undefined, created_by: req.user.id,
      }).save({ session });
      const e = await Encounter.findById(enc._id).session(session);
      e.status = 'ADMITTED';
      await e.save({ session });
      const inv = await billing.ensureInvoice(e, session);
      inv.admission = a._id;
      await inv.save({ session });
      await billing.syncRoomCharge(e._id, {}, session);
      for (const c of charges) {
        await billing.addItem(inv, { description: str(c.description), category: c.category === 'doctor_fee' ? 'doctor_fee' : 'other', amount: Number(c.amount), userId: req.user.id }, session);
      }
      return a;
    });
    await audit(req.user, `Admitted patient to Room ${room.room_no}`, adm.admission_code);
    res.status(201).json(await describe(adm));
  } catch (e) {
    // Without transactions (standalone MongoDB) make sure a failed admission never leaves the room blocked.
    if (reserved && !(await Admission.exists({ encounter: enc._id }))) {
      await Room.updateOne({ _id: room._id, status: 'OCCUPIED' }, { status: 'AVAILABLE' });
    }
    throw e;
  }
});

exports.update = wrap(async (req, res) => {
  const adm = await findOr404(Admission, req.params.id, 'Admission');
  if (adm.status !== 'ADMITTED') throw new AppError(409, 'This patient has already been discharged.', 'DISCHARGED');
  const expected = str(req.body?.expected_discharge);
  if (!isDate(expected)) throw new AppError(400, 'Please enter a valid expected discharge date.', 'VALIDATION');
  adm.expected_discharge = expected;
  await adm.save();
  await billing.syncRoomCharge(adm.encounter);
  await audit(req.user, 'Updated expected discharge date', adm.admission_code);
  res.json(await describe(adm));
});

// Past admissions (discharged) for the records screen.
exports.history = wrap(async (req, res) => {
  const adms = await Admission.find({ status: 'DISCHARGED' }).sort({ discharged_at: -1 }).limit(100)
    .populate('patient').populate('room');
  res.json(adms.map((a) => ({ ...a.toJSON() })));
});
