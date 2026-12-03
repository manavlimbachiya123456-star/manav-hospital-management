const {
  Encounter, InvoiceItem, Invoice, Payment, Admission, Consultation, Prescription, Patient, Service,
} = require('../models');
const {
  AppError, wrap, str, money, findOr404, startOfDay, calcAge,
} = require('../utils/helpers');
const { audit } = require('../services/audit');
const billing = require('../services/billing');
const settings = require('../services/settings');
const pdf = require('../services/pdf');
const visits = require('./visits');

const MAX_AMOUNT = 10000000;

exports.encounterBill = wrap(async (req, res) => {
  const enc = await findOr404(Encounter, req.params.id, 'Visit');
  if (enc.status === 'ADMITTED') await billing.syncRoomCharge(enc._id);
  const d = await visits.detail(enc._id, req.user.role);
  const adm = await Admission.findOne({ encounter: enc._id }).populate('room');
  res.json({ ...d, admission: adm });
});

exports.addCharge = wrap(async (req, res) => {
  const enc = await findOr404(Encounter, req.params.id, 'Visit');
  if (['CLOSED', 'CANCELLED'].includes(enc.status)) throw new AppError(409, 'This visit is closed. Charges can no longer be added.', 'INVOICE_FINAL');
  const description = str(req.body?.description);
  const category = req.body?.category === 'doctor_fee' ? 'doctor_fee' : 'other';
  const amount = money(req.body?.amount);
  if (!description) throw new AppError(400, 'Please enter a description for the charge.', 'VALIDATION');
  if (!(amount > 0) || amount > MAX_AMOUNT) throw new AppError(400, 'Please enter a valid amount.', 'VALIDATION');
  const inv = await billing.ensureInvoice(enc);
  await billing.addItem(inv, { description, category, amount, userId: req.user.id });
  const p = await Patient.findById(enc.patient);
  await audit(req.user, `Added charge "${description}" Rs.${amount}`, p.patient_code);
  res.status(201).json(await billing.summary(enc._id));
});

// Only unpaid manual charges can be removed; room and paid items never.
exports.deleteCharge = wrap(async (req, res) => {
  const item = await findOr404(InvoiceItem, req.params.id, 'Charge');
  const inv = await Invoice.findById(item.invoice);
  if (inv.status === 'FINAL' || item.status !== 'PENDING' || !['doctor_fee', 'other'].includes(item.category)) {
    throw new AppError(409, 'This charge cannot be removed.', 'NOT_REMOVABLE');
  }
  await item.deleteOne();
  await audit(req.user, `Removed charge "${item.description}" Rs.${item.amount}`, inv.invoice_no);
  res.json(await billing.summary(inv.encounter));
});

exports.pending = wrap(async (req, res) => res.json(await billing.pendingBills()));

exports.finals = wrap(async (req, res) => {
  const invs = await Invoice.find({ status: 'FINAL' }).sort({ finalized_at: -1 }).limit(100).populate('patient');
  const out = [];
  for (const inv of invs) {
    const s = await billing.summary(inv.encounter);
    out.push({
      encounter_id: String(inv.encounter), invoice_no: inv.invoice_no, finalized_at: inv.finalized_at,
      patient: { id: inv.patient.id, patient_code: inv.patient.patient_code, full_name: inv.patient.full_name },
      total: s.total, paid: s.paid, has_admission: !!inv.admission, admission_id: inv.admission || null,
    });
  }
  res.json(out);
});

exports.payments = wrap(async (req, res) => {
  const from = req.query.date ? startOfDay(new Date(`${req.query.date}T00:00:00`)) : startOfDay();
  const to = new Date(from); to.setDate(to.getDate() + 1);
  const rows = await Payment.find({ created_at: { $gte: from, $lt: to } }).sort({ _id: -1 })
    .populate('patient').populate('received_by', 'full_name').populate({ path: 'invoice', select: 'encounter invoice_no' });
  res.json(rows.map((p) => ({
    ...p.toJSON(), patient: { id: p.patient.id, patient_code: p.patient.patient_code, full_name: p.patient.full_name },
    received_by: p.received_by?.full_name, encounter_id: String(p.invoice.encounter),
  })));
});

// "Generate Final Bill": outstanding = total charges − already paid; full payment only.
exports.preview = wrap(async (req, res) => {
  const enc = await findOr404(Encounter, req.params.id, 'Visit');
  if (enc.status === 'ADMITTED') await billing.syncRoomCharge(enc._id, { final: true });
  res.json(await billing.summary(enc._id));
});

exports.finalize = wrap(async (req, res) => {
  const enc = await findOr404(Encounter, req.params.id, 'Visit');
  const r = await billing.finalize(enc._id, { method: str(req.body?.method), reference: str(req.body?.reference), userId: req.user.id });
  const p = await Patient.findById(enc.patient);
  await audit(req.user, `Generated final invoice ${r.summary.invoice.invoice_no}${r.admission ? ' and discharged patient' : ''}`, p.patient_code);
  res.json({ ...r, bill: r.summary });
});

exports.services = wrap(async (req, res) => {
  res.json(await Service.find({ active: true }).sort({ name: 1 }));
});

// ---------- PDFs ----------
async function context(encId, role) {
  const d = await visits.detail(encId, role);
  return { d, settings: await settings.getAll() };
}

exports.receiptPdf = wrap(async (req, res) => {
  const payment = await findOr404(Payment, req.params.id, 'Receipt');
  const invoice = await Invoice.findById(payment.invoice);
  const { d, settings: s } = await context(invoice.encounter, req.user.role);
  pdf.receiptPdf(res, { settings: s, patient: d.patient, payment, invoice, doctorName: d.doctor_name });
});

exports.invoicePdf = wrap(async (req, res) => {
  const enc = await findOr404(Encounter, req.params.id, 'Visit');
  if (enc.status === 'ADMITTED') await billing.syncRoomCharge(enc._id);
  const { d, settings: s } = await context(enc._id, req.user.role);
  const adm = await Admission.findOne({ encounter: enc._id }).populate('room');
  pdf.invoicePdf(res, { settings: s, patient: d.patient, bill: d.bill, doctorName: d.doctor_name, admission: adm, room: adm?.room });
});

exports.dischargePdf = wrap(async (req, res) => {
  const adm = await findOr404(Admission, req.params.id, 'Admission', 'room');
  if (adm.status !== 'DISCHARGED') throw new AppError(409, 'The discharge summary is available after the patient is discharged.', 'NOT_DISCHARGED');
  const { d, settings: s } = await context(adm.encounter, req.user.role);
  const [consultation, rx] = await Promise.all([
    Consultation.findOne({ encounter: adm.encounter }), Prescription.findOne({ encounter: adm.encounter }),
  ]);
  pdf.dischargePdf(res, {
    settings: s, patient: { ...d.patient, age_display: calcAge(d.patient) }, admission: adm, room: adm.room,
    doctorName: d.doctor_name, consultation, medicines: rx?.medicines || [], bill: d.bill,
  });
});
