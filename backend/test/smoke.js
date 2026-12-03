// End-to-end smoke test on a throwaway in-memory MongoDB replica set (so transactions are exercised).
// Run with: npm test
process.env.TZ = 'Asia/Kolkata';
process.env.JWT_SECRET = 'test-secret-test-secret';
process.env.AI_SERVICE_URL = 'http://127.0.0.1:9'; // AI service intentionally down: app must degrade gracefully
process.env.UPLOAD_DIR = require('path').join(require('os').tmpdir(), `mh-uploads-${Date.now()}`);

const assert = require('assert');

// Either set TEST_MONGODB_URI to an EMPTY throwaway database whose name ends in "_test"
// (e.g. mongodb://127.0.0.1:27017/manav_test), or let mongodb-memory-server download a mongod for you.
(async () => {
  let mongo = null;
  if (process.env.TEST_MONGODB_URI) {
    assert(/_test(\?|$)/.test(process.env.TEST_MONGODB_URI), 'TEST_MONGODB_URI database name must end with _test');
    process.env.MONGODB_URI = process.env.TEST_MONGODB_URI;
  } else {
    const { MongoMemoryReplSet } = require('mongodb-memory-server');
    mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    process.env.MONGODB_URI = mongo.getUri('mh_test');
  }
  process.env.SEED_PASSWORD = 'Test@12345';
  const { connect } = require('../src/config/db');
  const { app } = require('../src/server');
  await connect();
  await require('child_process').execFileSync('node', [require('path').join(__dirname, '../src/utils/seed.js')], { env: process.env, stdio: 'ignore' });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const call = async (token, method, path, body, raw) => {
    const isForm = body instanceof FormData;
    const res = await fetch(base + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
    if (raw) return res;
    const json = await res.json().catch(() => ({}));
    return { status: res.status, ...json, json };
  };
  const ok = (r, status = 200, label = '') => assert.strictEqual(r.status, status, `${label} expected ${status} got ${r.status}: ${r.message}`);
  const login = async (username, role) => (await call(null, 'POST', '/auth/login', { username, password: 'Test@12345', role })).token;
  let n = 0;
  const step = (m) => console.log(`✔ ${m}`);

  const rec = await login('reception', 'reception');
  const patel = await login('dr.patel', 'doctor');
  const shah = await login('dr.shah', 'doctor');
  const adm = await login('admin', 'admin');
  assert(rec && patel && shah && adm); step('logins for all roles');
  ok(await call(null, 'POST', '/auth/login', { username: 'reception', password: 'bad', role: 'reception' }), 401);
  ok(await call(null, 'POST', '/auth/login', { username: 'reception', password: 'Test@12345', role: 'doctor' }), 401, 'wrong role');
  ok(await call(null, 'GET', '/patients'), 401); step('bad credentials / wrong role / no token rejected');

  const doctors = (await call(rec, 'GET', '/doctors')).json;
  const drPatel = doctors.find((d) => d.name === 'Dr. Patel');

  const newPatient = (name, mobile) => call(rec, 'POST', '/patients', { full_name: name, gender: 'Male', mobile, village: 'Idar', age: 42 });
  ok(await newPatient('Rahul Patel', '12345'), 400, 'invalid mobile');
  const p1 = await newPatient('Rahul Patel', '9876543210'); ok(p1, 201);
  assert.strictEqual(p1.json.patient_code, 'P-000001');
  const dup = await newPatient('rahul patel', '9876543210'); ok(dup, 409); assert.strictEqual(dup.code, 'DUPLICATE_PATIENT');
  const p2 = await newPatient('Amit Shah', '9123456780'); ok(p2, 201);
  const found = (await call(rec, 'GET', '/patients?q=98765')).json; assert.strictEqual(found.length, 1);
  step('patient registration, validation, duplicate protection, search');

  // ---- Admission journey ----
  let v = await call(rec, 'POST', '/visits', { patient_id: p1.json.id, case_type: 'NEW', doctor_id: drPatel.id }); ok(v, 201);
  assert.strictEqual(v.json.bill.total, 500);
  ok(await call(rec, 'POST', '/visits', { patient_id: p1.json.id, case_type: 'NEW', doctor_id: drPatel.id }), 409, 'active visit');
  ok(await call(rec, 'POST', `/visits/${v.json.id}/pay`, {}), 400, 'method required');
  const paid = await call(rec, 'POST', `/visits/${v.json.id}/pay`, { method: 'UPI', reference: 'TXN1' }); ok(paid, 200);
  assert.strictEqual(paid.json.token_no, 1); assert.strictEqual(paid.json.status, 'WAITING');
  ok(await call(rec, 'POST', `/visits/${v.json.id}/pay`, { method: 'Cash' }), 409, 'double pay');
  let tok = await call(rec, 'GET', `/visits/${v.json.id}/token.pdf`, null, true); assert.strictEqual(tok.headers.get('content-type'), 'application/pdf');
  step('visit → consultation payment → token 001 → PDF');

  ok(await call(shah, 'POST', `/doctor/encounters/${v.json.id}/start`), 403, 'other doctor');
  ok(await call(rec, 'POST', '/doctor/call-next'), 403, 'reception on doctor route');
  const q = (await call(patel, 'GET', '/queue')).json; assert.strictEqual(q.length, 1);
  const called = await call(patel, 'POST', '/doctor/call-next'); ok(called, 200); assert.strictEqual(called.json.status, 'IN_CONSULTATION');
  const enc = v.json.id;
  ok(await call(patel, 'PUT', `/doctor/encounters/${enc}`, {
    symptoms: 'Fever 3 days', vitals: { bp: '120/80', temperature: '101' }, diagnosis: 'Viral fever', notes: 'Rest', admit: true,
    medicines: [{ name: 'Paracetamol', dosage: '500mg', frequency: 'TDS', duration: '5 days' }, { name: '' }],
  }), 200, 'save');
  const fd = new FormData();
  fd.append('report_type', 'Blood Report'); fd.append('file', new Blob([Buffer.from('%PDF-1.4 test')], { type: 'application/pdf' }), 'blood.pdf');
  const up = await call(patel, 'POST', `/doctor/encounters/${enc}/reports`, fd); ok(up, 201, 'upload');
  const bad = new FormData(); bad.append('report_type', 'X'); bad.append('file', new Blob([Buffer.from('not a pdf')], { type: 'application/pdf' }), 'x.pdf');
  ok(await call(patel, 'POST', `/doctor/encounters/${enc}/reports`, bad), 400, 'fake pdf rejected');
  const file = await call(patel, 'GET', `/reports/${up.json.id}/file`, null, true); assert.strictEqual(file.status, 200);
  assert.strictEqual((await call(null, 'GET', `/reports/${up.json.id}/file`, null, true)).status, 401);
  assert.strictEqual((await call(rec, 'GET', `/reports/${up.json.id}/file`, null, true)).status, 403);
  const ai = await call(patel, 'POST', `/ai/ask/${p1.json.id}`, { question: 'What was the last diagnosis?' });
  ok(ai, 503, 'AI down degrades gracefully'); assert(/unavailable/i.test(ai.message));
  ok(await call(patel, 'POST', `/doctor/encounters/${enc}/complete`, { diagnosis: '' }), 400, 'diagnosis required');
  ok(await call(patel, 'POST', `/doctor/encounters/${enc}/complete`, { diagnosis: 'Viral fever', notes: 'Rest', admit: true, medicines: [{ name: 'Paracetamol', dosage: '500mg', frequency: 'TDS', duration: '5 days' }], followup_date: '2026-11-20' }), 200, 'complete');
  ok(await call(patel, 'PUT', `/doctor/encounters/${enc}`, { diagnosis: 'x' }), 409, 'locked after completion');
  const hist = (await call(patel, 'GET', `/patients/${p1.json.id}/history`)).json; assert.strictEqual(hist.visits[0].diagnosis, 'Viral fever'); assert.strictEqual(hist.reports.length, 1);
  assert.strictEqual((await call(rec, 'GET', `/patients/${p1.json.id}/history`)).json.visits[0].diagnosis, undefined, 'reception sees no clinical data');
  step('doctor consultation, report upload (protected), AI-down handling, history, role separation');

  ok(await call(patel, 'GET', `/billing/encounters/${enc}`), 403, 'doctor on billing');
  const fin0 = await call(rec, 'POST', `/billing/encounters/${enc}/finalize`, { method: 'Cash' }); ok(fin0, 409, 'must admit first'); assert.strictEqual(fin0.code, 'ADMISSION_PENDING');
  const reqs = (await call(rec, 'GET', '/admissions/requests')).json; assert.strictEqual(reqs.length, 1);
  const rooms = (await call(rec, 'GET', '/rooms')).json; const room = rooms.find((r) => r.room_no === '101'); assert.strictEqual(room.ac, 'AC');
  const tomorrow = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const a = await call(rec, 'POST', '/admissions', { encounter_id: enc, room_id: room.id, expected_discharge: tomorrow, charges: [{ description: 'Procedure', amount: 1000 }] }); ok(a, 201, 'admit');
  assert.strictEqual(a.json.admission_code, 'ADM-00001'); assert.strictEqual(a.json.length_of_stay, 3);
  assert.strictEqual(a.json.room_charges, 7500);
  step('admission: room reserved, 3-day stay = Rs 7500');

  // second patient cannot take the occupied room
  const v2 = await call(rec, 'POST', '/visits', { patient_id: p2.json.id, case_type: 'NEW', doctor_id: drPatel.id }); ok(v2, 201);
  ok(await call(rec, 'POST', `/visits/${v2.json.id}/pay`, { method: 'Cash' }), 200);
  await call(patel, 'POST', '/doctor/call-next');
  ok(await call(patel, 'POST', `/doctor/encounters/${v2.json.id}/complete`, { diagnosis: 'Appendicitis', admit: true }), 200);
  const clash = await call(rec, 'POST', '/admissions', { encounter_id: v2.json.id, room_id: room.id }); ok(clash, 409, 'occupied room'); assert.strictEqual(clash.code, 'ROOM_OCCUPIED');
  const room102 = rooms.find((r) => r.room_no === '102');
  ok(await call(rec, 'POST', '/admissions', { encounter_id: v2.json.id, room_id: room102.id }), 201, 'second admit');
  step('occupied room cannot be assigned');

  ok(await call(rec, 'POST', `/billing/encounters/${enc}/charges`, { description: 'Doctor fee', category: 'doctor_fee', amount: 800 }), 201, 'charge');
  const prev = (await call(rec, 'GET', `/billing/encounters/${enc}/preview`)).json;
  assert.strictEqual(prev.total, 500 + 7500 + 1000 + 800); assert.strictEqual(prev.paid, 500); assert.strictEqual(prev.outstanding, 8800);
  ok(await call(rec, 'POST', `/billing/encounters/${enc}/finalize`, {}), 400, 'method required');
  const fin = await call(rec, 'POST', `/billing/encounters/${enc}/finalize`, { method: 'Card', reference: 'C1' }); ok(fin, 200, 'finalize');
  assert.strictEqual(fin.json.payment.amount, 8800); assert.strictEqual(fin.json.summary.outstanding, 0);
  assert.strictEqual(fin.json.summary.payments.length, 2, 'payments never overwritten');
  assert((await call(rec, 'GET', '/rooms')).json.find((r) => r.room_no === '101').status === 'AVAILABLE');
  ok(await call(rec, 'POST', `/billing/encounters/${enc}/finalize`, { method: 'Cash' }), 409, 'already closed');
  ok(await call(rec, 'POST', `/billing/encounters/${enc}/charges`, { description: 'late', amount: 5 }), 409, 'no charges after close');
  for (const path of [`/billing/invoice/${enc}.pdf`, `/billing/receipt/${fin.json.payment.id}.pdf`, `/billing/discharge/${a.json.id}.pdf`]) {
    const r = await call(rec, 'GET', path, null, true);
    assert.strictEqual(r.headers.get('content-type'), 'application/pdf', path);
    assert((await r.arrayBuffer()).byteLength > 1500, `${path} too small`);
  }
  step('final bill: outstanding Rs 8800 paid, invoice closed, room freed, PDFs generated');

  // ---- OPD-only journey ----
  const p3 = await newPatient('Jay Patel', '9000000001'); ok(p3, 201);
  const v3 = await call(rec, 'POST', '/visits', { patient_id: p3.json.id, case_type: 'OLD', doctor_id: drPatel.id });
  assert.strictEqual(v3.json.bill.total, 300);
  await call(rec, 'POST', `/visits/${v3.json.id}/pay`, { method: 'Cash' });
  await call(patel, 'POST', `/doctor/encounters/${v3.json.id}/start`);
  await call(patel, 'POST', `/doctor/encounters/${v3.json.id}/complete`, { diagnosis: 'Cold' });
  const f3 = await call(rec, 'POST', `/billing/encounters/${v3.json.id}/finalize`, {}); ok(f3, 200, 'zero-outstanding OPD close');
  assert.strictEqual(f3.json.payment, null);
  step('OPD journey closes with zero outstanding');

  // ---- Admin + audit ----
  const dash = (await call(adm, 'GET', '/dashboard/admin')).json;
  assert.strictEqual(dash.cards.today_admissions, 2); assert(dash.revenue.today.total > 9000); assert.strictEqual(dash.charts.daily_patients.length, 14);
  const rdash = (await call(rec, 'GET', '/dashboard/reception')).json; assert.strictEqual(rdash.admitted, 1);
  ok(await call(rec, 'GET', '/dashboard/admin'), 403);
  ok(await call(adm, 'PUT', '/admin/settings', { consultation_fee_new: 600 }), 200);
  const v4 = await call(rec, 'POST', '/visits', { patient_id: p3.json.id, case_type: 'NEW', doctor_id: drPatel.id }); assert.strictEqual(v4.json.bill.total, 600, 'fees come from settings');
  const audit = (await call(adm, 'GET', '/admin/audit')).json; assert(audit.total > 10);
  const { AuditLog } = require('../src/models');
  await assert.rejects(AuditLog.updateOne({}, { action: 'x' }), /read-only/);
  await assert.rejects(AuditLog.deleteMany({}), /read-only/);
  const rep = (await call(rec, 'GET', '/reports/daily')).json; assert.strictEqual(rep.by_method.UPI, 500);
  step('admin dashboard, settings-driven fees, immutable audit log, daily report');

  // ---- Monthly revenue analysis (admin only) ----
  const mon = await call(adm, 'GET', '/admin/revenue/monthly'); ok(mon, 200, 'monthly');
  assert(mon.json.collected > 9000, 'collected includes today payments');
  assert.strictEqual(mon.json.by_category.total, mon.json.collected, 'category split matches money collected');
  assert.strictEqual(mon.json.by_method.UPI + mon.json.by_method.Cash + mon.json.by_method.Card, mon.json.collected);
  assert(mon.json.doctors.length >= 1 && mon.json.doctors[0].revenue > 0);
  assert.strictEqual(mon.json.daily.reduce((s, d) => s + d.value, 0), mon.json.collected);
  assert(mon.json.patients.total >= 3);
  const tr = await call(adm, 'GET', '/admin/revenue/trend?months=12'); ok(tr, 200, 'trend');
  assert.strictEqual(tr.json.months.length, 12); assert.strictEqual(tr.json.months[11].total, mon.json.collected);
  ok(await call(adm, 'GET', '/admin/revenue/monthly?month=2026-13'), 400, 'bad month');
  ok(await call(rec, 'GET', '/admin/revenue/monthly'), 403, 'reception blocked');
  ok(await call(patel, 'GET', '/admin/revenue/trend'), 403, 'doctor blocked');
  const csvRes = await call(adm, 'GET', '/admin/revenue/export.csv', null, true); assert.strictEqual(csvRes.status, 200);
  const csv = await csvRes.text(); assert(csv.includes('Receipt No') && csv.includes('TOTAL') && csv.includes('RCT-'));
  ok(await call(rec, 'GET', '/admin/revenue/export.csv', null, true).then((r) => ({ status: r.status })), 403, 'csv blocked');
  step('monthly revenue, 12-month trend, doctor-wise split, CSV export, admin-only');

  console.log('\nALL SMOKE TESTS PASSED');
  server.close();
  if (!mongo) await require('mongoose').connection.dropDatabase();
  await require('mongoose').disconnect();
  if (mongo) await mongo.stop();
  process.exit(0);
})().catch((e) => { console.error('\n✘ FAILED:', e.message); console.error(e.stack.split('\n').slice(1, 4).join('\n')); process.exit(1); });
