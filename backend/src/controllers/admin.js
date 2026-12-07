const bcrypt = require('bcryptjs');
const {
  User, Doctor, Encounter, Consultation, Admission, Room, Payment, InvoiceItem, Service, AuditLog,
} = require('../models');
const {
  AppError, wrap, str, isMobile, isDate, findOr404, startOfDay, daysAgo, dateKey, money,
} = require('../utils/helpers');
const { audit } = require('../services/audit');
const billing = require('../services/billing');
const settings = require('../services/settings');

const TZ = process.env.TZ || 'Asia/Kolkata';
const REAL = { $nin: ['PAYMENT_PENDING', 'CANCELLED'] };
const sumOf = async (Model, match) => (await Model.aggregate([{ $match: match }, { $group: { _id: null, t: { $sum: '$amount' } } }]))[0]?.t || 0;

async function series(Model, match, days, valueExpr) {
  const rows = await Model.aggregate([
    { $match: match },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$created_at', timezone: TZ } }, v: valueExpr } },
  ]);
  const map = new Map(rows.map((r) => [r._id, r.v]));
  return Array.from({ length: days }, (_, i) => {
    const key = dateKey(daysAgo(days - 1 - i));
    return { date: key, value: map.get(key) || 0 };
  });
}

exports.receptionDashboard = wrap(async (req, res) => {
  const t = { created_at: { $gte: startOfDay() }, status: REAL };
  const [total, waiting, inConsult, completed, admitted, collection, pending] = await Promise.all([
    Encounter.countDocuments(t),
    Encounter.countDocuments({ ...t, status: 'WAITING' }),
    Encounter.countDocuments({ ...t, status: 'IN_CONSULTATION' }),
    Encounter.countDocuments({ ...t, status: { $in: ['COMPLETED', 'ADMITTED', 'CLOSED'] } }),
    Admission.countDocuments({ status: 'ADMITTED' }),
    sumOf(Payment, { created_at: { $gte: startOfDay() } }),
    billing.pendingBills(),
  ]);
  res.json({
    today_patients: total, waiting, in_consultation: inConsult, completed, admitted,
    pending_bills: money(pending.reduce((s, r) => s + r.outstanding, 0)), today_collection: money(collection),
  });
});

exports.adminDashboard = wrap(async (req, res) => {
  const today = startOfDay();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  const revenue = async (from) => {
    const rows = await InvoiceItem.aggregate([
      { $match: { status: 'PAID', paid_at: { $gte: from } } },
      { $group: { _id: '$category', t: { $sum: '$amount' } } },
    ]);
    const m = Object.fromEntries(rows.map((r) => [r._id, money(r.t)]));
    const out = { consultation: m.consultation || 0, doctor_fee: m.doctor_fee || 0, room: m.room || 0, other: m.other || 0 };
    out.total = money(out.consultation + out.doctor_fee + out.room + out.other);
    return out;
  };
  const [patients, consultations, admissionsToday, rooms, collection, pending, completedVisits, revToday, revMonth,
    dailyPatients, dailyRevenue, admitted30, total30] = await Promise.all([
    Encounter.countDocuments({ created_at: { $gte: today }, status: REAL }),
    Consultation.countDocuments({ completed_at: { $gte: today } }),
    Admission.countDocuments({ admitted_at: { $gte: today } }),
    Room.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    sumOf(Payment, { created_at: { $gte: today } }),
    billing.pendingBills(),
    Encounter.countDocuments({ closed_at: { $gte: today } }),
    revenue(today), revenue(monthStart),
    series(Encounter, { created_at: { $gte: daysAgo(13) }, status: REAL }, 14, { $sum: 1 }),
    series(Payment, { created_at: { $gte: daysAgo(13) } }, 14, { $sum: '$amount' }),
    Admission.countDocuments({ created_at: { $gte: daysAgo(29) } }),
    Encounter.countDocuments({ created_at: { $gte: daysAgo(29) }, status: REAL }),
  ]);
  const occ = Object.fromEntries(rooms.map((r) => [r._id, r.n]));
  res.json({
    cards: {
      today_patients: patients, today_consultations: consultations, today_admissions: admissionsToday,
      occupied_rooms: occ.OCCUPIED || 0, total_rooms: rooms.reduce((s, r) => s + r.n, 0),
      today_collection: money(collection), pending_bills: money(pending.reduce((s, r) => s + r.outstanding, 0)),
      completed_visits: completedVisits,
    },
    revenue: { today: revToday, month: revMonth },
    charts: {
      daily_patients: dailyPatients,
      daily_revenue: dailyRevenue.map((d) => ({ ...d, value: money(d.value) })),
      room_occupancy: [
        { name: 'Occupied', value: occ.OCCUPIED || 0 }, { name: 'Available', value: occ.AVAILABLE || 0 },
        { name: 'Maintenance', value: occ.MAINTENANCE || 0 },
      ],
      opd_vs_admitted: [{ name: 'OPD', value: Math.max(total30 - admitted30, 0) }, { name: 'Admitted', value: admitted30 }],
    },
  });
});

// Daily collection report (reception + admin).
exports.dailyReport = wrap(async (req, res) => {
  const day = str(req.query.date);
  if (day && !isDate(day)) throw new AppError(400, 'Please enter a valid date.', 'VALIDATION');
  const from = day ? startOfDay(new Date(`${day}T00:00:00`)) : startOfDay();
  const to = new Date(from); to.setDate(to.getDate() + 1);
  const range = { $gte: from, $lt: to };
  const [pays, patients, admissions, discharges] = await Promise.all([
    Payment.find({ created_at: range }).sort({ _id: 1 }).populate('patient', 'full_name patient_code').populate('received_by', 'full_name'),
    Encounter.countDocuments({ created_at: range, status: REAL }),
    Admission.countDocuments({ admitted_at: range }),
    Admission.countDocuments({ discharged_at: range }),
  ]);
  const byMethod = { Cash: 0, UPI: 0, Card: 0 };
  pays.forEach((p) => { byMethod[p.method] += p.amount; });
  res.json({
    date: dateKey(from), patients, admissions, discharges,
    total: money(pays.reduce((s, p) => s + p.amount, 0)),
    by_method: Object.fromEntries(Object.entries(byMethod).map(([k, v]) => [k, money(v)])),
    payments: pays.map((p) => ({
      id: p.id, receipt_no: p.receipt_no, time: p.created_at, method: p.method, kind: p.kind, amount: p.amount,
      patient_name: p.patient?.full_name, patient_code: p.patient?.patient_code, received_by: p.received_by?.full_name,
    })),
  });
});

// ---------- Settings ----------
exports.getSettings = wrap(async (req, res) => res.json(await settings.getAll()));

exports.putSettings = wrap(async (req, res) => {
  const b = req.body || {};
  for (const k of ['consultation_fee_new', 'consultation_fee_old', 'consultation_fee_emergency']) {
    if (b[k] !== undefined && !(Number(b[k]) >= 0)) throw new AppError(400, 'Consultation charges must be valid amounts.', 'VALIDATION');
  }
  if (b.hospital_name !== undefined && !str(b.hospital_name)) throw new AppError(400, 'Hospital name cannot be empty.', 'VALIDATION');
  for (const k of Object.keys(settings.DEFAULTS)) if (b[k] !== undefined) await settings.set(k, str(b[k]));
  await audit(req.user, 'Updated hospital settings', Object.keys(b).join(', '));
  res.json(await settings.getAll());
});

// ---------- Doctors ----------
const doctorRow = (d) => ({
  id: d.id, user_id: d.user.id, name: d.user.full_name, username: d.user.username, mobile: d.user.mobile,
  specialization: d.specialization, active: d.user.active,
});

exports.listDoctors = wrap(async (req, res) => {
  res.json((await Doctor.find().populate('user')).map(doctorRow));
});

exports.createDoctor = wrap(async (req, res) => {
  const b = req.body || {};
  const username = str(b.username).toLowerCase();
  if (!str(b.full_name) || username.length < 3) throw new AppError(400, 'Please enter the doctor\'s name and a username (min 3 characters).', 'VALIDATION');
  if (String(b.password || '').length < 8) throw new AppError(400, 'Password must be at least 8 characters.', 'VALIDATION');
  if (b.mobile && !isMobile(str(b.mobile))) throw new AppError(400, 'Please enter a valid 10-digit mobile number.', 'VALIDATION');
  if (await User.exists({ username })) throw new AppError(409, 'That username is already taken.', 'DUPLICATE_USER');
  const user = await User.create({
    username, full_name: str(b.full_name), mobile: str(b.mobile) || undefined, role: 'doctor',
    password_hash: await bcrypt.hash(String(b.password), 10),
  });
  const doc = await Doctor.create({ user: user._id, specialization: str(b.specialization) });
  await audit(req.user, 'Added doctor', username);
  res.status(201).json(doctorRow(await doc.populate('user')));
});

exports.updateDoctor = wrap(async (req, res) => {
  const doc = await findOr404(Doctor, req.params.id, 'Doctor', 'user');
  const b = req.body || {};
  if (b.full_name !== undefined) doc.user.full_name = str(b.full_name) || doc.user.full_name;
  if (b.mobile !== undefined) {
    if (b.mobile && !isMobile(str(b.mobile))) throw new AppError(400, 'Please enter a valid 10-digit mobile number.', 'VALIDATION');
    doc.user.mobile = str(b.mobile) || undefined;
  }
  if (b.active !== undefined) doc.user.active = !!b.active;
  if (b.password) {
    if (String(b.password).length < 8) throw new AppError(400, 'Password must be at least 8 characters.', 'VALIDATION');
    doc.user.password_hash = await bcrypt.hash(String(b.password), 10);
  }
  if (b.specialization !== undefined) doc.specialization = str(b.specialization);
  await doc.user.save();
  await doc.save();
  await audit(req.user, 'Updated doctor', doc.user.username);
  res.json(doctorRow(doc));
});

// ---------- Charge catalogue ----------
exports.listServices = wrap(async (req, res) => res.json(await Service.find().sort({ name: 1 })));

exports.saveService = wrap(async (req, res) => {
  const b = req.body || {};
  const data = {};
  if (b.name !== undefined || !req.params.id) {
    data.name = str(b.name);
    if (!data.name) throw new AppError(400, 'Please enter the service name.', 'VALIDATION');
  }
  if (b.default_price !== undefined) {
    data.default_price = Number(b.default_price);
    if (!(data.default_price >= 0)) throw new AppError(400, 'Please enter a valid price.', 'VALIDATION');
  }
  if (b.category !== undefined) data.category = b.category === 'doctor_fee' ? 'doctor_fee' : 'other';
  if (b.active !== undefined) data.active = !!b.active;
  const s = req.params.id
    ? await Service.findByIdAndUpdate(req.params.id, data, { new: true })
    : await Service.create(data);
  if (!s) throw new AppError(404, 'Service not found.', 'NOT_FOUND');
  await audit(req.user, req.params.id ? 'Updated service' : 'Added service', s.name);
  res.status(req.params.id ? 200 : 201).json(s);
});

// ---------- Audit log (read-only) ----------
exports.auditLog = wrap(async (req, res) => {
  const q = str(req.query.q);
  const filter = q ? { $or: ['user_name', 'action', 'record'].map((f) => ({ [f]: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') })) } : {};
  const limit = Math.min(Number(req.query.limit) || 100, 300);
  const [rows, total] = await Promise.all([
    AuditLog.find(filter).sort({ _id: -1 }).skip(Number(req.query.skip) || 0).limit(limit),
    AuditLog.countDocuments(filter),
  ]);
  res.json({ total, rows });
});
