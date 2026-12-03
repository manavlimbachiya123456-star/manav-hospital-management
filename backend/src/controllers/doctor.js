const fs = require('fs');
const {
  Encounter, Consultation, Prescription, MedicalReport, AiSummary, Patient,
} = require('../models');
const {
  AppError, wrap, str, isDate, today, startOfDay, findOr404, dateKey,
} = require('../utils/helpers');
const { audit } = require('../services/audit');
const ai = require('../services/ai');
const { hasValidSignature, reportFilePath } = require('../middleware/upload');
const visits = require('./visits');

async function ownEncounter(req, id) {
  const enc = await findOr404(Encounter, id, 'Visit');
  if (String(enc.doctor) !== String(req.user.doctorId)) {
    throw new AppError(403, 'This patient is assigned to another doctor.', 'NOT_YOUR_PATIENT');
  }
  return enc;
}

exports.dashboard = wrap(async (req, res) => {
  const base = { doctor: req.user.doctorId, created_at: { $gte: startOfDay() }, status: { $nin: ['PAYMENT_PENDING', 'CANCELLED'] } };
  const [total, waiting, completed] = await Promise.all([
    Encounter.countDocuments(base),
    Encounter.countDocuments({ ...base, status: { $in: ['WAITING', 'IN_CONSULTATION'] } }),
    Encounter.countDocuments({ ...base, status: { $in: ['COMPLETED', 'ADMITTED', 'CLOSED'] } }),
  ]);
  const mine = await Encounter.find({ doctor: req.user.doctorId }).distinct('_id');
  const followups = await Consultation.countDocuments({ encounter: { $in: mine }, followup_date: today() });
  res.json({ today_patients: total, waiting, completed, followups });
});

exports.callNext = wrap(async (req, res) => {
  const busy = await Encounter.findOne({ doctor: req.user.doctorId, status: 'IN_CONSULTATION', created_at: { $gte: startOfDay() } });
  if (busy) throw new AppError(409, 'Please complete the current consultation before calling the next patient.', 'BUSY', { encounter_id: busy.id });
  const next = await Encounter.findOneAndUpdate(
    { doctor: req.user.doctorId, status: 'WAITING', created_at: { $gte: startOfDay() } },
    { status: 'IN_CONSULTATION' }, { sort: { token_no: 1 }, new: true },
  );
  if (!next) throw new AppError(404, 'No patients are waiting right now.', 'QUEUE_EMPTY');
  await Consultation.updateOne({ encounter: next._id }, { $setOnInsert: { patient: next.patient } }, { upsert: true });
  await audit(req.user, `Called token ${next.token_no}`, next.id);
  res.json(await visits.detail(next._id, req.user.role));
});

exports.start = wrap(async (req, res) => {
  const enc = await ownEncounter(req, req.params.id);
  if (enc.status === 'WAITING') {
    enc.status = 'IN_CONSULTATION';
    await enc.save();
    await audit(req.user, 'Started consultation', enc.id);
  } else if (enc.status !== 'IN_CONSULTATION') {
    throw new AppError(409, 'This consultation cannot be started.', 'BAD_STATE');
  }
  await Consultation.updateOne({ encounter: enc._id }, { $setOnInsert: { patient: enc.patient } }, { upsert: true });
  res.json(await visits.detail(enc._id, req.user.role));
});

exports.get = wrap(async (req, res) => {
  const enc = await ownEncounter(req, req.params.id);
  const [consultation, prescription, reports] = await Promise.all([
    Consultation.findOne({ encounter: enc._id }),
    Prescription.findOne({ encounter: enc._id }),
    MedicalReport.find({ encounter: enc._id }).sort({ _id: -1 }),
  ]);
  const d = await visits.detail(enc._id, req.user.role);
  delete d.bill; // doctors never see financial data
  res.json({ ...d, consultation, medicines: prescription?.medicines || [], reports });
});

async function writeConsultation(enc, b) {
  if (enc.status !== 'IN_CONSULTATION') {
    throw new AppError(409, enc.status === 'WAITING'
      ? 'Please start the consultation first.' : 'This consultation is already completed and can no longer be edited.', 'BAD_STATE');
  }
  const v = b.vitals || {};
  const followup = str(b.followup_date);
  if (followup && !isDate(followup)) throw new AppError(400, 'Please enter a valid follow-up date.', 'VALIDATION');
  const c = await Consultation.findOneAndUpdate({ encounter: enc._id }, {
    patient: enc.patient,
    symptoms: str(b.symptoms),
    vitals: { bp: str(v.bp), temperature: str(v.temperature), pulse: str(v.pulse), spo2: str(v.spo2), weight: str(v.weight) },
    diagnosis: str(b.diagnosis), notes: str(b.notes), followup_date: followup, admit_recommended: !!b.admit,
  }, { upsert: true, new: true, setDefaultsOnInsert: true });
  const medicines = (Array.isArray(b.medicines) ? b.medicines : [])
    .map((m) => ({ name: str(m.name), dosage: str(m.dosage), frequency: str(m.frequency), duration: str(m.duration) }))
    .filter((m) => m.name);
  await Prescription.findOneAndUpdate({ encounter: enc._id }, { patient: enc.patient, medicines }, { upsert: true, new: true, setDefaultsOnInsert: true });
  return c;
}

exports.save = wrap(async (req, res) => {
  const enc = await ownEncounter(req, req.params.id);
  const c = await writeConsultation(enc, req.body || {});
  await audit(req.user, 'Saved consultation', enc.id);
  res.json({ ok: true, consultation: c });
});

exports.complete = wrap(async (req, res) => {
  const enc = await ownEncounter(req, req.params.id);
  const b = req.body || {};
  if (!str(b.diagnosis)) throw new AppError(400, 'Please enter a diagnosis before completing the consultation.', 'VALIDATION');
  const c = await writeConsultation(enc, b);
  c.status = 'COMPLETED';
  c.completed_at = new Date();
  await c.save();
  enc.status = 'COMPLETED';
  enc.admission_requested = !!b.admit;
  await enc.save();
  await audit(req.user, b.admit ? 'Completed consultation and requested admission' : 'Completed consultation', enc.id);
  // Feed the AI index in the background; the consultation is already safely saved.
  ai.ingestConsultation(enc._id).catch((e) => console.error('[ai] consultation not indexed:', e.message));
  res.json({ ok: true, status: enc.status, admission_requested: enc.admission_requested });
});

exports.uploadReport = wrap(async (req, res) => {
  const file = req.file;
  const discard = () => file && fs.promises.unlink(file.path).catch(() => {});
  try {
    if (!file) throw new AppError(400, 'Please choose a PDF, JPG or PNG file to upload.', 'NO_FILE');
    const enc = await ownEncounter(req, req.params.id);
    if (!['IN_CONSULTATION', 'COMPLETED'].includes(enc.status)) {
      throw new AppError(409, 'Reports can only be added during or right after the consultation.', 'BAD_STATE');
    }
    const report_type = str(req.body.report_type);
    const report_date = str(req.body.report_date) || today();
    if (!report_type) throw new AppError(400, 'Please enter the report type (for example Blood Report).', 'VALIDATION');
    if (!isDate(report_date)) throw new AppError(400, 'Please enter a valid report date.', 'VALIDATION');
    if (!hasValidSignature(file.path, file.mimetype)) throw new AppError(400, 'That file looks damaged or is not a real PDF/JPG/PNG.', 'BAD_FILE');

    const report = await MedicalReport.create({
      patient: enc.patient, encounter: enc._id, report_type, report_date, stored_name: file.filename,
      original_name: file.originalname.slice(0, 200), mime: file.mimetype, uploaded_by: req.user.id,
    });
    const p = await Patient.findById(enc.patient);
    await audit(req.user, `Uploaded report "${report_type}"`, p.patient_code);
    ai.ingestReport(report)
      .then(() => MedicalReport.updateOne({ _id: report._id }, { ai_indexed: true }))
      .catch((e) => console.error('[ai] report not indexed:', e.message));
    res.status(201).json(report);
  } catch (e) {
    await discard();
    throw e;
  }
});

// Protected download: needs a valid token and the doctor/admin role; never a public URL.
exports.reportFile = wrap(async (req, res) => {
  const r = await findOr404(MedicalReport, req.params.id, 'Report');
  const p = await Patient.findById(r.patient);
  await audit(req.user, `Opened report "${r.report_type}"`, p.patient_code);
  res.setHeader('Content-Type', r.mime);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `inline; filename="${r.original_name.replace(/[^\w.\- ]/g, '_')}"`);
  res.sendFile(reportFilePath(r.stored_name), (err) => {
    if (err && !res.headersSent) res.status(404).json({ message: 'The report file could not be found.' });
  });
});

// ---- AI summary / RAG (answers come only from this patient's own records) ----
exports.latestSummary = wrap(async (req, res) => {
  await findOr404(Patient, req.params.patientId, 'Patient');
  const s = await AiSummary.findOne({ patient: req.params.patientId }).sort({ _id: -1 });
  res.json(s || null);
});

exports.generateSummary = wrap(async (req, res) => {
  const p = await findOr404(Patient, req.params.patientId, 'Patient');
  const r = await ai.summarize(p.id);
  const s = await AiSummary.create({ patient: p._id, summary: r.summary, sources: r.sources || [], generated_by: req.user.id });
  await audit(req.user, 'Generated AI patient summary', p.patient_code);
  res.json(s);
});

exports.ask = wrap(async (req, res) => {
  const p = await findOr404(Patient, req.params.patientId, 'Patient');
  const question = str(req.body?.question);
  if (question.length < 3) throw new AppError(400, 'Please type your question about this patient.', 'VALIDATION');
  if (question.length > 400) throw new AppError(400, 'Please keep the question under 400 characters.', 'VALIDATION');
  const r = await ai.ask(p.id, question);
  await audit(req.user, 'Asked AI about patient history', p.patient_code);
  res.json({ answer: r.answer, sources: r.sources || [], generated_on: dateKey() });
});
