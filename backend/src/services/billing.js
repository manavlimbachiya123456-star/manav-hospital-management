const { withTransaction } = require('../config/db');
const {
  Invoice, InvoiceItem, Payment, Admission, Room, Encounter, nextSeq,
} = require('../models');
const { AppError, money, today, startOfDay, receiptNo, invoiceNo } = require('../utils/helpers');

const invoiceFor = (encId, session = null) => Invoice.findOne({ encounter: encId }).session(session);

async function ensureInvoice(enc, session = null) {
  let inv = await invoiceFor(enc._id, session);
  if (!inv) {
    const n = await nextSeq('invoice', session);
    inv = await new Invoice({ patient: enc.patient, encounter: enc._id, invoice_no: invoiceNo(n) }).save({ session });
  }
  return inv;
}

async function addItem(invoice, { description, category, amount, userId }, session = null) {
  if (invoice.status === 'FINAL') throw new AppError(409, 'This bill is already final and cannot be changed.', 'INVOICE_FINAL');
  return new InvoiceItem({
    invoice: invoice._id, description, category, amount: money(amount), added_by: userId,
  }).save({ session });
}

const dayDiff = (a, b) => Math.max(1, Math.round((startOfDay(b) - startOfDay(a)) / 86400000));

// While admitted we bill up to the later of expected discharge and today;
// at final billing we bill the actual stay.
function roomStay(adm, { final = false } = {}) {
  const now = new Date();
  let end;
  if (adm.discharged_at) end = adm.discharged_at;
  else if (final) end = now;
  else {
    const exp = adm.expected_discharge ? new Date(`${adm.expected_discharge}T00:00:00`) : null;
    end = exp && exp > startOfDay(now) ? exp : now;
  }
  const days = dayDiff(adm.admitted_at, end);
  return { days, amount: money(days * adm.daily_rate) };
}

async function syncRoomCharge(encId, opts = {}, session = null) {
  const inv = await invoiceFor(encId, session);
  if (!inv || inv.status === 'FINAL') return;
  const adm = await Admission.findOne({ encounter: encId }).session(session);
  if (!adm) return;
  const room = await Room.findById(adm.room).session(session);
  const { days, amount } = roomStay(adm, opts);
  const description = `Room charges – Room ${room.room_no} (${days} day${days > 1 ? 's' : ''} × Rs. ${adm.daily_rate})`;
  const item = await InvoiceItem.findOne({ invoice: inv._id, category: 'room' }).session(session);
  if (item) {
    item.description = description;
    item.amount = amount;
    await item.save({ session });
  } else {
    await addItem(inv, { description, category: 'room', amount }, session);
  }
  if (!inv.admission) { inv.admission = adm._id; await inv.save({ session }); }
}

async function summary(encId, session = null) {
  const invoice = await invoiceFor(encId, session);
  if (!invoice) return null;
  const items = await InvoiceItem.find({ invoice: invoice._id }).sort({ _id: 1 }).session(session);
  const payments = await Payment.find({ invoice: invoice._id }).sort({ _id: 1 }).session(session);
  const total = money(items.reduce((s, i) => s + i.amount, 0));
  const paid = money(payments.reduce((s, p) => s + p.amount, 0));
  return { invoice, items, payments, total, paid, outstanding: money(total - paid) };
}

async function recordPayment({ invoice, patient, amount, method, reference, kind, userId }, session = null) {
  const n = await nextSeq('receipt', session);
  return new Payment({
    receipt_no: receiptNo(n), invoice: invoice._id, patient, amount: money(amount),
    method, reference: reference || undefined, kind, received_by: userId,
  }).save({ session });
}

// Consultation fee → receipt → token → patient enters the doctor's queue.
function payConsultation(encId, { method, reference, userId }) {
  return withTransaction(async (session) => {
    const enc = await Encounter.findById(encId).session(session);
    if (!enc) throw new AppError(404, 'Visit not found.', 'NOT_FOUND');
    if (enc.status !== 'PAYMENT_PENDING') {
      throw new AppError(409, 'The consultation fee is already paid, or this visit was cancelled.', 'NOT_PAYABLE');
    }
    const inv = await invoiceFor(enc._id, session);
    const item = await InvoiceItem.findOne({ invoice: inv._id, category: 'consultation' }).session(session);
    const payment = await recordPayment(
      { invoice: inv, patient: enc.patient, amount: item.amount, method, reference, kind: 'CONSULTATION', userId }, session,
    );
    item.status = 'PAID';
    item.paid_at = new Date();
    await item.save({ session });
    enc.token_no = await nextSeq(`token:${enc.doctor}:${today()}`, session);
    enc.status = 'WAITING';
    await enc.save({ session });
    return { encounter: enc, payment };
  });
}

// One atomic step: settle the outstanding balance (full payment only), finalise the
// invoice, close the visit and, if admitted, discharge the patient and free the room.
function finalize(encId, { method, reference, userId }) {
  return withTransaction(async (session) => {
    const enc = await Encounter.findById(encId).session(session);
    if (!enc) throw new AppError(404, 'Visit not found.', 'NOT_FOUND');
    if (enc.status === 'CLOSED') throw new AppError(409, 'This visit is already closed.', 'ALREADY_CLOSED');
    if (!['COMPLETED', 'ADMITTED'].includes(enc.status)) {
      throw new AppError(409, 'The doctor has not completed this consultation yet.', 'NOT_READY');
    }
    if (enc.status === 'COMPLETED' && enc.admission_requested) {
      throw new AppError(409, 'The doctor has asked to admit this patient. Please admit the patient first.', 'ADMISSION_PENDING');
    }
    const adm = await Admission.findOne({ encounter: enc._id }).session(session);
    if (adm) await syncRoomCharge(enc._id, { final: true }, session);

    const s = await summary(enc._id, session);
    if (s.outstanding > 0 && !['Cash', 'UPI', 'Card'].includes(method)) {
      throw new AppError(400, 'Please choose a payment method.', 'METHOD_REQUIRED');
    }
    let payment = null;
    if (s.outstanding > 0) {
      payment = await recordPayment(
        { invoice: s.invoice, patient: enc.patient, amount: s.outstanding, method, reference, kind: 'FINAL', userId }, session,
      );
    }
    const now = new Date();
    await InvoiceItem.updateMany({ invoice: s.invoice._id, status: 'PENDING' }, { status: 'PAID', paid_at: now }, { session });
    s.invoice.status = 'FINAL';
    s.invoice.finalized_at = now;
    await s.invoice.save({ session });
    if (adm) {
      adm.status = 'DISCHARGED';
      adm.discharged_at = now;
      await adm.save({ session });
      await Room.updateOne({ _id: adm.room }, { status: 'AVAILABLE' }, { session });
    }
    enc.status = 'CLOSED';
    enc.closed_at = now;
    await enc.save({ session });
    return { payment, admission: adm, summary: await summary(enc._id, session) };
  });
}

// Every open bill with an outstanding balance (completed or admitted patients).
async function pendingBills() {
  const encs = await Encounter.find({ status: { $in: ['COMPLETED', 'ADMITTED'] } }).populate('patient');
  const rows = [];
  for (const e of encs) {
    if (e.status === 'ADMITTED') await syncRoomCharge(e._id);
    const s = await summary(e._id);
    if (!s || s.outstanding <= 0) continue;
    rows.push({
      encounter_id: e.id, status: e.status, invoice_no: s.invoice.invoice_no,
      patient: { id: e.patient.id, patient_code: e.patient.patient_code, full_name: e.patient.full_name },
      total: s.total, paid: s.paid, outstanding: s.outstanding,
    });
  }
  return rows;
}

module.exports = {
  pendingBills, invoiceFor, ensureInvoice, addItem, roomStay, syncRoomCharge, summary, recordPayment, payConsultation, finalize,
};
