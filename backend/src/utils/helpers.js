const mongoose = require('mongoose');

class AppError extends Error {
  constructor(status, message, code, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const pad = (n, len) => String(n).padStart(len, '0');
const patientCode = (n) => `P-${pad(n, 6)}`;
const admissionCode = (n) => `ADM-${pad(n, 5)}`;
const receiptNo = (n) => `RCT-${pad(n, 6)}`;
const invoiceNo = (n) => `INV-${new Date().getFullYear()}-${pad(n, 6)}`;

const isMobile = (m) => /^[6-9]\d{9}$/.test(String(m || ''));
const money = (n) => Math.round(Number(n || 0) * 100) / 100;
const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const validId = (id) => mongoose.isValidObjectId(id);

// Local (server timezone, Asia/Kolkata by default) calendar helpers.
const dateKey = (d = new Date()) => {
  const x = new Date(d);
  return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const today = () => dateKey();
const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const endOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };
const daysAgo = (n) => { const x = startOfDay(); x.setDate(x.getDate() - n); return x; };

function calcAge(p) {
  if (p.dob && isDate(p.dob)) {
    const b = new Date(p.dob);
    const t = new Date();
    let a = t.getFullYear() - b.getFullYear();
    if (t < new Date(t.getFullYear(), b.getMonth(), b.getDate())) a -= 1;
    return Math.max(a, 0);
  }
  return p.age ?? null;
}

// Loads a document by id or throws a friendly 404 (also guards against malformed ids).
async function findOr404(Model, id, label = 'Record', populate) {
  if (!validId(id)) throw new AppError(404, `${label} not found.`, 'NOT_FOUND');
  let q = Model.findById(id);
  if (populate) q = q.populate(populate);
  const doc = await q;
  if (!doc) throw new AppError(404, `${label} not found.`, 'NOT_FOUND');
  return doc;
}

module.exports = {
  AppError, wrap, pad, patientCode, admissionCode, receiptNo, invoiceNo,
  isMobile, money, str, isDate, validId, dateKey, today, startOfDay, endOfDay, daysAgo, calcAge, findOr404,
};
