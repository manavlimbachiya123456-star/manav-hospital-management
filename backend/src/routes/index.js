const express = require('express');
const rateLimit = require('express-rate-limit');
const { authenticate, requireRole } = require('../middleware/auth');
const { upload } = require('../middleware/upload');
const auth = require('../controllers/auth');
const patients = require('../controllers/patients');
const visits = require('../controllers/visits');
const doctor = require('../controllers/doctor');
const adm = require('../controllers/admissions');
const bill = require('../controllers/billing');
const admin = require('../controllers/admin');
const revenue = require('../controllers/revenue');
const cash = require('../controllers/cashClosing');

const r = express.Router();
const REC = requireRole('reception');
const DOC = requireRole('doctor');
const ADM = requireRole('admin');
const CLINICAL = requireRole('doctor', 'admin');
const FIN_VIEW = requireRole('reception', 'admin'); // doctors never touch financial data

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  message: { message: 'Too many sign-in attempts. Please wait a few minutes and try again.' },
});

r.get('/health', (req, res) => res.json({ ok: true }));
r.post('/auth/login', loginLimiter, auth.login);

// Everything below requires a valid token.
r.use(authenticate);
r.get('/auth/me', auth.me);
r.put('/auth/password', auth.changePassword);

// Patients
r.get('/patients', requireRole('reception', 'doctor', 'admin'), patients.search);
r.post('/patients', REC, patients.create);
r.get('/patients/:id', requireRole('reception', 'doctor', 'admin'), patients.get);
r.put('/patients/:id', REC, patients.update);
r.get('/patients/:id/history', requireRole('reception', 'doctor', 'admin'), patients.history);

// Visits, tokens, queue
r.get('/doctors', requireRole('reception', 'doctor', 'admin'), visits.doctors);
r.post('/visits', REC, visits.create);
r.get('/visits/:id', requireRole('reception', 'admin'), visits.get);
r.post('/visits/:id/pay', REC, visits.pay);
r.post('/visits/:id/cancel', REC, visits.cancel);
r.get('/visits/:id/token.pdf', REC, visits.tokenPdf);
r.get('/queue', requireRole('reception', 'doctor', 'admin'), visits.queue);

// Doctor workspace (clinical editing is doctor-only)
r.get('/doctor/dashboard', DOC, doctor.dashboard);
r.post('/doctor/call-next', DOC, doctor.callNext);
r.post('/doctor/encounters/:id/start', DOC, doctor.start);
r.get('/doctor/encounters/:id', DOC, doctor.get);
r.put('/doctor/encounters/:id', DOC, doctor.save);
r.post('/doctor/encounters/:id/complete', DOC, doctor.complete);
r.post('/doctor/encounters/:id/reports', DOC, upload.single('file'), doctor.uploadReport);
r.get('/reports/:id/file', CLINICAL, doctor.reportFile);

// AI (per-patient RAG)
r.get('/ai/summary/:patientId', DOC, doctor.latestSummary);
r.post('/ai/summary/:patientId', DOC, doctor.generateSummary);
r.post('/ai/ask/:patientId', DOC, doctor.ask);

// Rooms & admissions
r.get('/rooms', requireRole('reception', 'admin'), adm.rooms);
r.post('/rooms', ADM, adm.createRoom);
r.put('/rooms/:id', ADM, adm.updateRoom);
r.get('/admissions/requests', REC, adm.requests);
r.get('/admissions/history', FIN_VIEW, adm.history);
r.get('/admissions', FIN_VIEW, adm.current);
r.post('/admissions', REC, adm.create);
r.get('/admissions/:id', FIN_VIEW, adm.get);
r.put('/admissions/:id', REC, adm.update);

// Billing (reception-only financial operations)
r.get('/billing/pending', FIN_VIEW, bill.pending);
r.get('/billing/final', FIN_VIEW, bill.finals);
r.get('/billing/payments', FIN_VIEW, bill.payments);
r.get('/billing/services', REC, bill.services);
r.get('/billing/encounters/:id', FIN_VIEW, bill.encounterBill);
r.get('/billing/encounters/:id/preview', REC, bill.preview);
r.post('/billing/encounters/:id/charges', REC, bill.addCharge);
r.post('/billing/encounters/:id/finalize', REC, bill.finalize);
r.delete('/billing/items/:id', REC, bill.deleteCharge);
r.get('/billing/receipt/:id.pdf', FIN_VIEW, bill.receiptPdf);
r.get('/billing/invoice/:id.pdf', FIN_VIEW, bill.invoicePdf);
r.get('/billing/discharge/:id.pdf', requireRole('reception', 'admin', 'doctor'), bill.dischargePdf);

// Dashboards, reports, settings, administration
r.get('/dashboard/reception', REC, admin.receptionDashboard);
r.get('/dashboard/admin', ADM, admin.adminDashboard);
r.get('/cash-closing/today', REC, cash.today);
r.post('/cash-closing', REC, cash.close);
r.get('/admin/cash-closings', ADM, cash.list);
r.get('/reports/daily', FIN_VIEW, admin.dailyReport);
r.get('/settings', admin.getSettings);
r.put('/admin/settings', ADM, admin.putSettings);
r.get('/admin/doctors', ADM, admin.listDoctors);
r.post('/admin/doctors', ADM, admin.createDoctor);
r.put('/admin/doctors/:id', ADM, admin.updateDoctor);
r.get('/admin/services', requireRole('admin'), admin.listServices);
r.post('/admin/services', ADM, admin.saveService);
r.put('/admin/services/:id', ADM, admin.saveService);
r.get('/admin/audit', ADM, admin.auditLog);
r.get('/admin/revenue/monthly', ADM, revenue.monthly);
r.get('/admin/revenue/trend', ADM, revenue.trend);
r.get('/admin/revenue/export.csv', ADM, revenue.exportCsv);

module.exports = r;
