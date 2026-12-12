const { mongoose } = require('../config/db');

const { Schema } = mongoose;
const { ObjectId } = Schema.Types;
const ref = (to, extra = {}) => ({ type: ObjectId, ref: to, ...extra });

// JSON output: expose `id`, hide internals and password hashes.
const toJSON = {
  virtuals: true,
  versionKey: false,
  transform: (doc, ret) => { delete ret._id; delete ret.password_hash; return ret; },
};
const make = (name, def, opts = {}) => {
  const schema = new Schema(def, {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' }, toJSON, toObject: toJSON, ...opts,
  });
  return { schema, model: mongoose.model(name, schema) };
};

// Atomic counters: patient codes, tokens (per doctor per day), receipts, invoices, admissions.
const Counter = mongoose.model('Counter', new Schema({ _id: String, seq: { type: Number, default: 0 } }));
async function nextSeq(key, session = null) {
  const doc = await Counter.findByIdAndUpdate(key, { $inc: { seq: 1 } }, { new: true, upsert: true, session });
  return doc.seq;
}

const Setting = mongoose.model('Setting', new Schema({ key: { type: String, unique: true }, value: String }));

const User = make('User', {
  username: { type: String, required: true, unique: true, lowercase: true, trim: true },
  mobile: String,
  full_name: { type: String, required: true },
  password_hash: { type: String, required: true },
  role: { type: String, enum: ['reception', 'doctor', 'admin'], required: true },
  active: { type: Boolean, default: true },
}).model;

const Doctor = make('Doctor', { user: ref('User', { required: true, unique: true }), specialization: String }).model;

const Patient = make('Patient', {
  patient_code: { type: String, unique: true, sparse: true },
  full_name: { type: String, required: true, trim: true, index: true },
  gender: { type: String, enum: ['Male', 'Female'], required: true },
  mobile: { type: String, required: true, index: true },
  village: { type: String, required: true },
  address: String,
  age: Number,
  dob: String,
  created_by: ref('User'),
}).model;

const Encounter = make('Encounter', {
  patient: ref('Patient', { required: true, index: true }),
  doctor: ref('Doctor', { required: true }),
  case_type: { type: String, enum: ['NEW', 'OLD'], required: true },
  is_emergency: { type: Boolean, default: false, index: true },
  status: {
    type: String, index: true, default: 'PAYMENT_PENDING',
    enum: ['PAYMENT_PENDING', 'WAITING', 'IN_CONSULTATION', 'COMPLETED', 'ADMITTED', 'CLOSED', 'CANCELLED'],
  },
  token_no: Number,
  admission_requested: { type: Boolean, default: false },
  created_by: ref('User'),
  closed_at: Date,
}).model;

const Consultation = make('Consultation', {
  encounter: ref('Encounter', { required: true, unique: true }),
  patient: ref('Patient', { required: true, index: true }),
  symptoms: String,
  vitals: { bp: String, temperature: String, pulse: String, spo2: String, weight: String },
  diagnosis: String,
  notes: String,
  followup_date: String,
  admit_recommended: { type: Boolean, default: false },
  status: { type: String, enum: ['DRAFT', 'COMPLETED'], default: 'DRAFT' },
  completed_at: Date,
}).model;

const Prescription = make('Prescription', {
  encounter: ref('Encounter', { required: true, unique: true }),
  patient: ref('Patient', { required: true, index: true }),
  medicines: [{ name: String, dosage: String, frequency: String, duration: String }],
}).model;

const MedicalReport = make('MedicalReport', {
  patient: ref('Patient', { required: true, index: true }),
  encounter: ref('Encounter', { required: true }),
  report_type: { type: String, required: true },
  report_date: { type: String, required: true },
  stored_name: { type: String, required: true },
  original_name: String,
  mime: String,
  uploaded_by: ref('User'),
  ai_indexed: { type: Boolean, default: false },
}).model;

const Room = make('Room', {
  room_no: { type: String, required: true, unique: true },
  room_type: { type: String, default: 'General' },
  ac: { type: String, enum: ['AC', 'Non-AC'], required: true },
  rate: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ['AVAILABLE', 'OCCUPIED', 'MAINTENANCE'], default: 'AVAILABLE' },
}).model;

const Admission = make('Admission', {
  admission_code: { type: String, unique: true, sparse: true },
  patient: ref('Patient', { required: true, index: true }),
  encounter: ref('Encounter', { required: true, unique: true }),
  room: ref('Room', { required: true }),
  daily_rate: { type: Number, required: true, min: 0 },
  admitted_at: { type: Date, required: true },
  expected_discharge: String,
  discharged_at: Date,
  status: { type: String, enum: ['ADMITTED', 'DISCHARGED'], default: 'ADMITTED', index: true },
  created_by: ref('User'),
}).model;

const Service = make('Service', {
  name: { type: String, required: true },
  category: { type: String, enum: ['doctor_fee', 'other'], default: 'other' },
  default_price: { type: Number, default: 0, min: 0 },
  active: { type: Boolean, default: true },
}).model;

const Invoice = make('Invoice', {
  invoice_no: { type: String, unique: true, sparse: true },
  patient: ref('Patient', { required: true, index: true }),
  encounter: ref('Encounter', { required: true, unique: true }),
  admission: ref('Admission'),
  status: { type: String, enum: ['OPEN', 'FINAL'], default: 'OPEN' },
  finalized_at: Date,
}).model;

const InvoiceItem = make('InvoiceItem', {
  invoice: ref('Invoice', { required: true, index: true }),
  description: { type: String, required: true },
  category: { type: String, enum: ['consultation', 'doctor_fee', 'room', 'other'], required: true },
  amount: { type: Number, required: true, min: 0 },
  status: { type: String, enum: ['PENDING', 'PAID'], default: 'PENDING' },
  added_by: ref('User'),
  paid_at: Date,
}).model;

// Every payment is its own immutable record; nothing is ever overwritten.
const Payment = make('Payment', {
  receipt_no: { type: String, unique: true, sparse: true },
  invoice: ref('Invoice', { required: true, index: true }),
  patient: ref('Patient', { required: true, index: true }),
  amount: { type: Number, required: true, min: 0 },
  method: { type: String, enum: ['Cash', 'UPI', 'Card'], required: true },
  reference: String,
  kind: { type: String, enum: ['CONSULTATION', 'FINAL'], required: true },
  received_by: ref('User'),
}).model;

// Append-only audit trail: update/delete operations are rejected at the schema level.
const audit = make('AuditLog', {
  user: ObjectId, user_name: String, role: String, action: { type: String, required: true }, record: String,
}, { timestamps: { createdAt: 'created_at', updatedAt: false } });
const block = function blockAuditChange() { throw new Error('Audit log is read-only'); };
['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete']
  .forEach((op) => audit.schema.pre(op, block));
audit.schema.pre('save', function guard() { if (!this.isNew) throw new Error('Audit log is read-only'); });
const AuditLog = audit.model;

// One end-of-day cash count per cashier per day. Never edited after it is submitted.
const cc = make('CashClosing', {
  date: { type: String, required: true, index: true }, // local calendar day, YYYY-MM-DD
  user: ref('User', { required: true }),
  expected_cash: { type: Number, required: true },
  expected_upi: { type: Number, required: true },
  expected_card: { type: Number, required: true },
  expected_total: { type: Number, required: true },
  payments_count: { type: Number, default: 0 },
  counted_cash: { type: Number, required: true, min: 0 },
  difference: { type: Number, required: true }, // counted - expected (negative = shortage)
  note: String,
  closed_at: { type: Date, default: Date.now },
});
cc.schema.index({ date: 1, user: 1 }, { unique: true });
const CashClosing = cc.model;

const AiSummary = make('AiSummary', {
  patient: ref('Patient', { required: true, index: true }),
  summary: { type: String, required: true },
  sources: { type: Array, default: [] },
  generated_by: ref('User'),
}).model;

module.exports = {
  Counter, nextSeq, Setting, User, Doctor, Patient, Encounter, Consultation, Prescription, MedicalReport,
  Room, Admission, Service, Invoice, InvoiceItem, Payment, AuditLog, AiSummary, CashClosing,
};
