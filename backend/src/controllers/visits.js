const { withTransaction } = require('../config/db');
const {
  Patient, Doctor, Encounter, InvoiceItem,
} = require('../models');
const {
  AppError, wrap, str, findOr404, startOfDay, calcAge,
} = require('../utils/helpers');
const { audit } = require('../services/audit');
const billing = require('../services/billing');
const settings = require('../services/settings');
const pdf = require('../services/pdf');

const POPULATE = [
  { path: 'patient' },
  { path: 'doctor', populate: 'user' },
];

async function detail(encId, role) {
  const enc = await Encounter.findById(encId).populate(POPULATE);
  const p = enc.patient.toJSON();
  p.age_display = calcAge(enc.patient);
  if (role === 'doctor') p.mobile = `XXXXXXX${enc.patient.mobile.slice(-3)}`;
  return {
    ...enc.toJSON(), patient: p, doctor_name: enc.doctor.user.full_name,
    doctor_id: enc.doctor.id, bill: await billing.summary(enc._id),
  };
}

exports.doctors = wrap(async (req, res) => {
  const docs = await Doctor.find().populate('user');
  res.json(docs.filter((d) => d.user.active).map((d) => ({ id: d.id, name: d.user.full_name, specialization: d.specialization })));
});

// Creates a NEW encounter for a new or returning patient. Never duplicates the patient.
exports.create = wrap(async (req, res) => {
  const { patient_id: patientId, case_type: caseType, doctor_id: doctorId } = req.body || {};
  const emergency = req.body?.is_emergency === true || req.body?.is_emergency === 'true';
  if (!['NEW', 'OLD'].includes(caseType)) throw new AppError(400, 'Please select New Case or Old Case.', 'VALIDATION');
  const patient = await findOr404(Patient, patientId, 'Patient');
  const doctor = await findOr404(Doctor, doctorId, 'Doctor', 'user');
  if (!doctor.user.active) throw new AppError(400, 'This doctor is not available.', 'VALIDATION');

  const active = await Encounter.findOne({ patient: patient._id, status: { $in: ['PAYMENT_PENDING', 'WAITING', 'IN_CONSULTATION'] } });
  if (active) {
    throw new AppError(409, 'This patient already has an active visit today. Please complete or cancel it first.', 'ACTIVE_VISIT', { encounter_id: active.id });
  }
  const s = await settings.getAll();
  const fee = Number(emergency ? s.consultation_fee_emergency : caseType === 'NEW' ? s.consultation_fee_new : s.consultation_fee_old);

  const enc = await withTransaction(async (session) => {
    const e = await new Encounter({
      patient: patient._id, doctor: doctor._id, case_type: caseType, is_emergency: emergency, created_by: req.user.id,
    }).save({ session });
    const inv = await billing.ensureInvoice(e, session);
    await billing.addItem(inv, {
      description: `${emergency ? 'Emergency consultation fee' : 'Consultation fee'} (${caseType === 'NEW' ? 'New case' : 'Old case'})`, category: 'consultation', amount: fee, userId: req.user.id,
    }, session);
    return e;
  });
  await audit(req.user, `Created ${emergency ? 'EMERGENCY ' : ''}${caseType.toLowerCase()} case visit`, patient.patient_code);
  res.status(201).json(await detail(enc._id, req.user.role));
});

exports.get = wrap(async (req, res) => {
  const enc = await findOr404(Encounter, req.params.id, 'Visit');
  res.json(await detail(enc._id, req.user.role));
});

// Collect consultation fee → receipt → token → doctor's queue.
exports.pay = wrap(async (req, res) => {
  const method = str(req.body?.method);
  if (!['Cash', 'UPI', 'Card'].includes(method)) throw new AppError(400, 'Please choose a payment method.', 'METHOD_REQUIRED');
  const enc = await findOr404(Encounter, req.params.id, 'Visit');
  const { payment } = await billing.payConsultation(enc._id, { method, reference: str(req.body?.reference), userId: req.user.id });
  const out = await detail(enc._id, req.user.role);
  await audit(req.user, `Collected consultation payment ${payment.receipt_no} (token ${out.token_no})`, out.patient.patient_code);
  res.json({ ...out, payment });
});

exports.cancel = wrap(async (req, res) => {
  const enc = await findOr404(Encounter, req.params.id, 'Visit');
  if (enc.status !== 'PAYMENT_PENDING') throw new AppError(409, 'Only visits that are not yet paid can be cancelled.', 'NOT_CANCELLABLE');
  enc.status = 'CANCELLED';
  await enc.save();
  await InvoiceItem.deleteMany({ invoice: (await billing.invoiceFor(enc._id))._id, status: 'PENDING' });
  await audit(req.user, 'Cancelled unpaid visit', enc.id);
  res.json({ ok: true });
});

// Today's queue (doctors only see their own patients).
exports.queue = wrap(async (req, res) => {
  const filter = {
    created_at: { $gte: startOfDay() },
    status: { $nin: ['PAYMENT_PENDING', 'CANCELLED'] },
  };
  if (req.user.role === 'doctor') filter.doctor = req.user.doctorId;
  else if (req.query.doctor) filter.doctor = req.query.doctor;
  const encs = await Encounter.find(filter).sort({ is_emergency: -1, token_no: 1 }).populate(POPULATE); // emergencies first
  res.json(encs.map((e) => ({
    id: e.id, token_no: e.token_no, case_type: e.case_type, is_emergency: !!e.is_emergency, status: e.status, time: e.created_at,
    patient: { id: e.patient.id, patient_code: e.patient.patient_code, full_name: e.patient.full_name },
    doctor_name: e.doctor.user.full_name, doctor_id: e.doctor.id,
  })));
});

exports.tokenPdf = wrap(async (req, res) => {
  const d = await detail(req.params.id, req.user.role);
  if (!d.token_no) throw new AppError(409, 'No token has been issued for this visit yet.', 'NO_TOKEN');
  pdf.tokenPdf(res, { settings: await settings.getAll(), patient: d.patient, encounter: d, doctorName: d.doctor_name });
});

exports.detail = detail;
