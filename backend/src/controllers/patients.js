const {
  Patient, Encounter, Consultation, Prescription, MedicalReport, Admission, nextSeq,
} = require('../models');
const {
  AppError, wrap, str, isMobile, isDate, patientCode, calcAge, findOr404,
} = require('../utils/helpers');
const { audit } = require('../services/audit');

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Doctors see a masked mobile number.
function view(p, role) {
  const o = p.toJSON();
  o.age_display = calcAge(p);
  if (role === 'doctor') o.mobile = `XXXXXXX${p.mobile.slice(-3)}`;
  return o;
}

function parseBody(b) {
  const full_name = str(b.full_name).replace(/\s+/g, ' ');
  const mobile = str(b.mobile).replace(/[\s-]/g, '');
  const errors = {};
  if (full_name.length < 2) errors.full_name = 'Please enter the patient\'s full name.';
  if (!['Male', 'Female'].includes(b.gender)) errors.gender = 'Please select Male or Female.';
  if (!isMobile(mobile)) errors.mobile = 'Please enter a valid 10-digit mobile number.';
  if (!str(b.village)) errors.village = 'Please enter the village.';
  const age = b.age === '' || b.age == null ? null : Number(b.age);
  const dob = str(b.dob);
  if (dob && !isDate(dob)) errors.dob = 'Please enter a valid date of birth.';
  if (!dob && (age == null || !Number.isInteger(age) || age < 0 || age > 120)) errors.age = 'Please enter the age (0–120) or date of birth.';
  if (Object.keys(errors).length) throw new AppError(400, 'Please correct the highlighted fields.', 'VALIDATION', { errors });
  return {
    full_name, mobile, gender: b.gender, village: str(b.village), address: str(b.address),
    dob: dob || undefined, age: dob ? undefined : age,
  };
}

exports.create = wrap(async (req, res) => {
  const data = parseBody(req.body || {});
  const dup = await Patient.findOne({ mobile: data.mobile, full_name: new RegExp(`^${esc(data.full_name)}$`, 'i') });
  if (dup) {
    throw new AppError(409, 'This patient is already registered. Please open the existing record.', 'DUPLICATE_PATIENT', { patient: view(dup, req.user.role) });
  }
  const n = await nextSeq('patient');
  const p = await Patient.create({ ...data, patient_code: patientCode(n), created_by: req.user.id });
  await audit(req.user, 'Created patient', p.patient_code);
  res.status(201).json(view(p, req.user.role));
});

exports.update = wrap(async (req, res) => {
  const p = await findOr404(Patient, req.params.id, 'Patient');
  const data = parseBody({ ...p.toJSON(), ...req.body });
  p.set({ ...data, dob: data.dob ?? null, age: data.age ?? null });
  await p.save();
  await audit(req.user, 'Updated patient details', p.patient_code);
  res.json(view(p, req.user.role));
});

// Search by Patient ID, mobile number or name.
exports.search = wrap(async (req, res) => {
  const q = str(req.query.q);
  const filter = q
    ? { $or: ['patient_code', 'mobile', 'full_name'].map((f) => ({ [f]: new RegExp(esc(q), 'i') })) }
    : {};
  const patients = await Patient.find(filter).sort({ _id: -1 }).limit(50);
  const encs = await Encounter.find({ patient: { $in: patients.map((p) => p._id) }, status: { $ne: 'CANCELLED' } }).sort({ _id: -1 });
  const latest = new Map();
  encs.forEach((e) => { if (!latest.has(String(e.patient))) latest.set(String(e.patient), e); });
  res.json(patients.map((p) => {
    const e = latest.get(String(p._id));
    return { ...view(p, req.user.role), last_visit: e ? e.created_at : null, current_status: e && e.status !== 'CLOSED' ? e.status : null };
  }));
});

exports.get = wrap(async (req, res) => {
  const p = await findOr404(Patient, req.params.id, 'Patient');
  const open = await Encounter.findOne({ patient: p._id, status: { $in: ['PAYMENT_PENDING', 'WAITING', 'IN_CONSULTATION', 'COMPLETED', 'ADMITTED'] } }).sort({ _id: -1 });
  res.json({ ...view(p, req.user.role), active_visit: open });
});

// Full history. Clinical details (diagnosis, medicines, reports) are for doctors/admin only.
exports.history = wrap(async (req, res) => {
  const p = await findOr404(Patient, req.params.id, 'Patient');
  const clinical = req.user.role !== 'reception';
  const encs = await Encounter.find({ patient: p._id, status: { $nin: ['PAYMENT_PENDING', 'CANCELLED'] } })
    .sort({ _id: -1 }).populate({ path: 'doctor', populate: 'user' });
  const ids = encs.map((e) => e._id);
  const [cons, rxs, reports, adms] = await Promise.all([
    clinical ? Consultation.find({ encounter: { $in: ids } }) : [],
    clinical ? Prescription.find({ encounter: { $in: ids } }) : [],
    clinical ? MedicalReport.find({ patient: p._id }).sort({ _id: -1 }).populate('uploaded_by', 'full_name') : [],
    Admission.find({ encounter: { $in: ids } }).populate('room'),
  ]);
  const by = (arr) => new Map(arr.map((x) => [String(x.encounter), x]));
  const cMap = by(cons); const rMap = by(rxs); const aMap = by(adms);
  const visits = encs.map((e) => {
    const c = cMap.get(String(e._id));
    const adm = aMap.get(String(e._id));
    return {
      id: e.id, date: e.created_at, status: e.status, case_type: e.case_type, is_emergency: !!e.is_emergency, token_no: e.token_no,
      doctor_name: e.doctor?.user?.full_name,
      admission: adm ? { id: adm.id, code: adm.admission_code, room_no: adm.room.room_no, status: adm.status } : null,
      ...(clinical && c ? {
        symptoms: c.symptoms, vitals: c.vitals, diagnosis: c.diagnosis, notes: c.notes, followup_date: c.followup_date,
        medicines: rMap.get(String(e._id))?.medicines || [],
      } : {}),
    };
  });
  if (clinical) await audit(req.user, 'Viewed patient medical history', p.patient_code);
  res.json({ patient: view(p, req.user.role), visits, reports });
});
