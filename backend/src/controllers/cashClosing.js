const mongoose = require('mongoose');
const { Payment, CashClosing, User } = require('../models');
const {
  AppError, wrap, str, money, isDate, today, startOfDay, endOfDay,
} = require('../utils/helpers');
const { audit } = require('../services/audit');

const TZ = process.env.TZ || 'Asia/Kolkata';

// What this cashier actually received in a time window, split by payment method.
async function collected(userId, from, to) {
  const rows = await Payment.aggregate([
    { $match: { received_by: new mongoose.Types.ObjectId(String(userId)), created_at: { $gte: from, $lte: to } } },
    { $group: { _id: '$method', t: { $sum: '$amount' }, n: { $sum: 1 } } },
  ]);
  const get = (m) => money(rows.find((r) => r._id === m)?.t || 0);
  const out = { cash: get('Cash'), upi: get('UPI'), card: get('Card'), count: rows.reduce((s, r) => s + r.n, 0) };
  out.total = money(out.cash + out.upi + out.card);
  return out;
}

const closingJson = (c) => c && ({
  id: c.id, date: c.date, closed_at: c.closed_at, counted_cash: c.counted_cash, difference: c.difference, note: c.note || '',
  expected: { cash: c.expected_cash, upi: c.expected_upi, card: c.expected_card, total: c.expected_total, count: c.payments_count },
});

// Reception: today's expected totals (and the closing, if already submitted).
exports.today = wrap(async (req, res) => {
  const date = today();
  const exp = await collected(req.user.id, startOfDay(), endOfDay());
  const closing = await CashClosing.findOne({ date, user: req.user.id });
  let late = null;
  if (closing) {
    const after = await collected(req.user.id, new Date(closing.closed_at.getTime() + 1), endOfDay());
    if (after.count) late = after;
  }
  res.json({ date, expected: exp, closing: closingJson(closing), late_payments: late });
});

// Reception: submit the counted cash. One closing per cashier per day; it cannot be edited afterwards.
exports.close = wrap(async (req, res) => {
  const counted = Number(req.body?.counted_cash);
  if (req.body?.counted_cash === '' || req.body?.counted_cash == null || !Number.isFinite(counted) || counted < 0) {
    throw new AppError(400, 'Please enter the cash you counted (0 or more).', 'VALIDATION');
  }
  const date = today();
  if (await CashClosing.exists({ date, user: req.user.id })) {
    throw new AppError(409, "Today's cash is already closed.", 'ALREADY_CLOSED');
  }
  const exp = await collected(req.user.id, startOfDay(), endOfDay());
  const counts = money(counted);
  const difference = money(counts - exp.cash);
  const note = str(req.body?.note).slice(0, 500);
  if (difference !== 0 && !note) {
    throw new AppError(400, 'The counted cash does not match. Please write a short reason in the note.', 'NOTE_REQUIRED');
  }
  let doc;
  try {
    doc = await CashClosing.create({
      date, user: req.user.id, expected_cash: exp.cash, expected_upi: exp.upi, expected_card: exp.card,
      expected_total: exp.total, payments_count: exp.count, counted_cash: counts, difference, note,
    });
  } catch (e) {
    if (e.code === 11000) throw new AppError(409, "Today's cash is already closed.", 'ALREADY_CLOSED');
    throw e;
  }
  await audit(req.user, `Closed daily cash: expected ${exp.cash}, counted ${counts}, difference ${difference}`, date);
  res.status(201).json({ date, expected: exp, closing: closingJson(doc), late_payments: null });
});

// Admin: closings in a date range, totals, and days with payments but no closing.
exports.list = wrap(async (req, res) => {
  const to = isDate(str(req.query.to)) ? str(req.query.to) : today();
  const fromDefault = new Date(`${to}T00:00:00`); fromDefault.setDate(fromDefault.getDate() - 29);
  const from = isDate(str(req.query.from)) ? str(req.query.from) : fromDefault.toISOString().slice(0, 10);
  if (from > to) throw new AppError(400, 'The start date must be before the end date.', 'VALIDATION');

  const rows = await CashClosing.find({ date: { $gte: from, $lte: to } }).sort({ date: -1, closed_at: -1 }).populate('user', 'full_name');
  const closings = rows.map((c) => ({ ...closingJson(c), cashier: c.user?.full_name || '–', cashier_id: c.user?.id }));

  const perDay = await Payment.aggregate([
    { $match: { created_at: { $gte: new Date(`${from}T00:00:00`), $lte: new Date(`${to}T23:59:59.999`) }, received_by: { $ne: null } } },
    { $group: { _id: { d: { $dateToString: { format: '%Y-%m-%d', date: '$created_at', timezone: TZ } }, u: '$received_by' }, t: { $sum: '$amount' }, n: { $sum: 1 } } },
  ]);
  const closed = new Set(rows.map((c) => `${c.date}|${c.user?.id}`));
  const names = Object.fromEntries((await User.find({ _id: { $in: perDay.map((p) => p._id.u) } }, 'full_name')).map((u) => [u.id, u.full_name]));
  const unclosed = perDay
    .filter((p) => p._id.d < today() && !closed.has(`${p._id.d}|${p._id.u}`))
    .map((p) => ({ date: p._id.d, cashier: names[String(p._id.u)] || '–', total: money(p.t), count: p.n }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));

  const sum = (f) => money(closings.reduce((s, c) => s + f(c), 0));
  res.json({
    from, to, closings, unclosed,
    summary: {
      closings: closings.length,
      expected_cash: sum((c) => c.expected.cash), counted_cash: sum((c) => c.counted_cash),
      net_difference: sum((c) => c.difference),
      shortage: sum((c) => (c.difference < 0 ? c.difference : 0)), excess: sum((c) => (c.difference > 0 ? c.difference : 0)),
      mismatched: closings.filter((c) => c.difference !== 0).length,
      upi: sum((c) => c.expected.upi), card: sum((c) => c.expected.card),
    },
  });
});
