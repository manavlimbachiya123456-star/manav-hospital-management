const fs = require('fs');
const path = require('path');
const env = require('../config/env');
const { Encounter, Consultation, Prescription } = require('../models');
const { AppError, dateKey } = require('../utils/helpers');

const UNAVAILABLE = 'The AI assistant is unavailable right now. Your records are safe — please try again in a few minutes.';

async function call(route, { json, form, timeout = 90000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(env.aiUrl + route, {
      method: 'POST',
      headers: { 'X-Service-Key': env.aiKey, ...(json ? { 'Content-Type': 'application/json' } : {}) },
      body: json ? JSON.stringify(json) : form,
      signal: ctrl.signal,
    });
    if (!res.ok) {
      console.error('[ai] service returned', res.status, await res.text().catch(() => ''));
      throw new AppError(503, UNAVAILABLE, 'AI_UNAVAILABLE');
    }
    return await res.json();
  } catch (e) {
    if (e instanceof AppError) throw e;
    console.error('[ai] call failed', e.message);
    throw new AppError(503, UNAVAILABLE, 'AI_UNAVAILABLE');
  } finally {
    clearTimeout(timer);
  }
}

async function ingestReport(report) {
  const buf = fs.readFileSync(path.join(env.uploadDir, report.stored_name));
  const form = new FormData();
  form.append('patient_id', String(report.patient));
  form.append('doc_id', `report-${report.id}`);
  form.append('title', `${report.report_type} – ${report.report_date}`);
  form.append('doc_date', report.report_date);
  form.append('doc_type', 'report');
  form.append('file', new Blob([buf], { type: report.mime }), report.original_name);
  return call('/ingest/file', { form, timeout: 180000 });
}

async function ingestConsultation(encId) {
  const enc = await Encounter.findById(encId).populate({ path: 'doctor', populate: 'user' });
  const c = await Consultation.findOne({ encounter: encId });
  if (!enc || !c) return null;
  const rx = await Prescription.findOne({ encounter: encId });
  const date = dateKey(enc.created_at);
  const v = c.vitals || {};
  const meds = (rx?.medicines || []).map((m) => `${m.name} ${m.dosage || ''} ${m.frequency || ''} for ${m.duration || '-'}`);
  const text = [
    `Consultation on ${date} with ${enc.doctor.user.full_name}.`,
    c.symptoms && `Symptoms: ${c.symptoms}`,
    `Vitals: BP ${v.bp || '-'}, Temp ${v.temperature || '-'}, Pulse ${v.pulse || '-'}, SpO2 ${v.spo2 || '-'}, Weight ${v.weight || '-'}.`,
    c.diagnosis && `Diagnosis: ${c.diagnosis}`,
    meds.length && `Prescription: ${meds.join('; ')}`,
    c.notes && `Doctor notes: ${c.notes}`,
    c.followup_date && `Follow-up date: ${c.followup_date}`,
  ].filter(Boolean).join('\n');
  return call('/ingest/text', {
    json: {
      patient_id: String(enc.patient), doc_id: `consult-${encId}`,
      title: `Consultation – ${date}`, doc_date: date, doc_type: 'consultation', text,
    },
  });
}

const summarize = (patientId) => call('/summary', { json: { patient_id: String(patientId) } });
const ask = (patientId, question) => call('/ask', { json: { patient_id: String(patientId), question } });

module.exports = { ingestReport, ingestConsultation, summarize, ask };
