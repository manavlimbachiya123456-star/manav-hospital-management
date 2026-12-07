const { Payment, InvoiceItem, Encounter, Admission, Doctor } = require('../models');
const { AppError, wrap, str, money, dateKey } = require('../utils/helpers');
const { audit } = require('../services/audit');
const billing = require('../services/billing');

const TZ = process.env.TZ || 'Asia/Kolkata';
const REAL = { $nin: ['PAYMENT_PENDING', 'CANCELLED'] };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const CATS = ['consultation', 'doctor_fee', 'room', 'other'];

const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const label = (key) => { const [y, m] = key.split('-'); return `${MONTHS[Number(m) - 1]} ${y}`; };

// "2026-11" -> { key, from, to, prevFrom }. Defaults to the current month.
function parseMonth(raw) {
  const v = str(raw) || monthKey(new Date());
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v) || Number(v.slice(0, 4)) < 2000) {
    throw new AppError(400, 'Please choose a valid month.', 'VALIDATION');
  }
  const y = Number(v.slice(0, 4)); const m = Number(v.slice(5, 7));
  return { key: v, from: new Date(y, m - 1, 1), to: new Date(y, m, 1), prevFrom: new Date(y, m - 2, 1), days: new Date(y, m, 0).getDate() };
}

const catTotals = (rows) => {
  const m = Object.fromEntries(rows.map((r) => [r._id, r.t]));
  const out = Object.fromEntries(CATS.map((c) => [c, money(m[c] || 0)]));
  out.total = money(CATS.reduce((s, c) => s + (m[c] || 0), 0));
  return out;
};

const paidItems = (from, to) => ({ status: 'PAID', paid_at: { $gte: from, $lt: to } });

// ---- One month in detail ----
exports.monthly = wrap(async (req, res) => {
  const { key, from, to, prevFrom, days } = parseMonth(req.query.month);
  const pay = { created_at: { $gte: from, $lt: to } };
  const [byDay, byMethod, cats, patients, newCases, emergencies, admissions, discharges, prev, perDoctor, pending] = await Promise.all([
    Payment.aggregate([{ $match: pay }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$created_at', timezone: TZ } }, v: { $sum: '$amount' } } }]),
    Payment.aggregate([{ $match: pay }, { $group: { _id: '$method', t: { $sum: '$amount' }, n: { $sum: 1 } } }]),
    InvoiceItem.aggregate([{ $match: paidItems(from, to) }, { $group: { _id: '$category', t: { $sum: '$amount' } } }]),
    Encounter.countDocuments({ created_at: { $gte: from, $lt: to }, status: REAL }),
    Encounter.countDocuments({ created_at: { $gte: from, $lt: to }, status: REAL, case_type: 'NEW' }),
    Encounter.countDocuments({ created_at: { $gte: from, $lt: to }, status: REAL, is_emergency: true }),
    Admission.countDocuments({ admitted_at: { $gte: from, $lt: to } }),
    Admission.countDocuments({ discharged_at: { $gte: from, $lt: to } }),
    Payment.aggregate([{ $match: { created_at: { $gte: prevFrom, $lt: from } } }, { $group: { _id: null, t: { $sum: '$amount' } } }]),
    InvoiceItem.aggregate([
      { $match: paidItems(from, to) },
      { $lookup: { from: 'invoices', localField: 'invoice', foreignField: '_id', as: 'inv' } }, { $unwind: '$inv' },
      { $lookup: { from: 'encounters', localField: 'inv.encounter', foreignField: '_id', as: 'enc' } }, { $unwind: '$enc' },
      { $group: { _id: '$enc.doctor', revenue: { $sum: '$amount' }, visits: { $addToSet: '$enc._id' } } },
    ]),
    billing.pendingBills(),
  ]);

  const dayMap = new Map(byDay.map((r) => [r._id, r.v]));
  const daily = Array.from({ length: days }, (_, i) => {
    const date = `${key}-${String(i + 1).padStart(2, '0')}`;
    return { date, label: String(i + 1), value: money(dayMap.get(date) || 0) };
  });
  const collected = money(daily.reduce((s, d) => s + d.value, 0));
  const methods = { Cash: 0, UPI: 0, Card: 0 };
  byMethod.forEach((r) => { methods[r._id] = money(r.t); });
  const best = daily.reduce((b, d) => (d.value > (b?.value ?? -1) ? d : b), null);
  const activeDays = daily.filter((d) => d.value > 0);
  const prevTotal = money(prev[0]?.t || 0);

  const docs = await Doctor.find({ _id: { $in: perDoctor.map((d) => d._id) } }).populate('user', 'full_name');
  const nameOf = new Map(docs.map((d) => [d.id, d.user?.full_name || 'Doctor']));

  res.json({
    month: key, label: label(key),
    collected,
    by_category: catTotals(cats),
    by_method: methods,
    daily,
    best_day: best && best.value > 0 ? best : null,
    avg_per_active_day: activeDays.length ? money(collected / activeDays.length) : 0,
    previous: { label: label(monthKey(prevFrom)), collected: prevTotal, change_pct: prevTotal > 0 ? Math.round(((collected - prevTotal) / prevTotal) * 1000) / 10 : null },
    patients: { total: patients, new_cases: newCases, old_cases: patients - newCases, emergency_cases: emergencies, admissions, discharges, avg_income_per_visit: patients ? money(collected / patients) : 0 },
    doctors: perDoctor
      .map((d) => ({ id: String(d._id), name: nameOf.get(String(d._id)) || 'Doctor', visits: d.visits.length, revenue: money(d.revenue) }))
      .sort((a, b) => b.revenue - a.revenue),
    pending_now: money(pending.reduce((s, r) => s + r.outstanding, 0)),
  });
});

// ---- Last N months, for the trend chart ----
exports.trend = wrap(async (req, res) => {
  const n = Math.min(Math.max(Number(req.query.months) || 12, 3), 24);
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth() - (n - 1), 1);
  const to = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const fmt = (f) => ({ $dateToString: { format: '%Y-%m', date: f, timezone: TZ } });
  const [pays, items, visits] = await Promise.all([
    Payment.aggregate([{ $match: { created_at: { $gte: from, $lt: to } } }, { $group: { _id: fmt('$created_at'), t: { $sum: '$amount' } } }]),
    InvoiceItem.aggregate([{ $match: paidItems(from, to) }, { $group: { _id: { m: fmt('$paid_at'), c: '$category' }, t: { $sum: '$amount' } } }]),
    Encounter.aggregate([{ $match: { created_at: { $gte: from, $lt: to }, status: REAL } }, { $group: { _id: fmt('$created_at'), n: { $sum: 1 } } }]),
  ]);
  const rows = Array.from({ length: n }, (_, i) => {
    const key = monthKey(new Date(from.getFullYear(), from.getMonth() + i, 1));
    const row = { month: key, label: label(key), total: 0, patients: 0, ...Object.fromEntries(CATS.map((c) => [c, 0])) };
    return row;
  });
  const at = new Map(rows.map((r) => [r.month, r]));
  pays.forEach((r) => { if (at.has(r._id)) at.get(r._id).total = money(r.t); });
  items.forEach((r) => { if (at.has(r._id.m)) at.get(r._id.m)[r._id.c] = money(r.t); });
  visits.forEach((r) => { if (at.has(r._id)) at.get(r._id).patients = r.n; });
  const best = rows.reduce((b, r) => (r.total > (b?.total ?? -1) ? r : b), null);
  const sum = rows.reduce((s, r) => s + r.total, 0);
  res.json({
    months: rows, total: money(sum), average: money(sum / n),
    best_month: best && best.total > 0 ? { month: best.month, label: best.label, total: best.total } : null,
  });
});

// ---- CSV statement of every payment in a month (for the accountant) ----
// Cells starting with = + - @ are prefixed so spreadsheets never run them as formulas.
const cell = (v) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

exports.exportCsv = wrap(async (req, res) => {
  const { key, from, to } = parseMonth(req.query.month);
  const pays = await Payment.find({ created_at: { $gte: from, $lt: to } }).sort({ created_at: 1 })
    .populate('patient', 'full_name patient_code').populate('received_by', 'full_name');
  const head = ['Receipt No', 'Date', 'Time', 'Patient ID', 'Patient Name', 'Payment Type', 'Method', 'Reference', 'Amount (INR)', 'Received By'];
  const lines = [head.map(cell).join(',')];
  let total = 0;
  pays.forEach((p) => {
    total += p.amount;
    const t = new Date(p.created_at);
    lines.push([
      p.receipt_no, dateKey(t), t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ }),
      p.patient?.patient_code, p.patient?.full_name, p.kind === 'FINAL' ? 'Final bill' : 'Consultation', p.method, p.reference, p.amount.toFixed(2), p.received_by?.full_name,
    ].map(cell).join(','));
  });
  lines.push(['', '', '', '', '', '', '', 'TOTAL', money(total).toFixed(2), ''].map(cell).join(','));
  await audit(req.user, 'Exported monthly revenue statement', key);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="manav-hospital-revenue-${key}.csv"`);
  res.send(`﻿${lines.join('\r\n')}\r\n`);
});
