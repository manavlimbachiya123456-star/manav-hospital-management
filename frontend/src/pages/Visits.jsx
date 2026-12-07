import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Printer, Search } from 'lucide-react';
import { api, openFile } from '../services/api';
import useLoad from '../hooks/useLoad';
import { useAuth } from '../hooks/useAuth';
import { money, fmtTime, token3, CASE } from '../utils/format';
import { Alert, Badge, CaseTag, Confirm, Field, Loading, PageHead, PatientLink, Pid, Table, useDebounced } from '../components/ui';

const METHODS = ['Cash', 'UPI', 'Card'];

function PatientPicker({ onPick }) {
  const [q, setQ] = useState('');
  const d = useDebounced(q.trim(), 300);
  const res = useLoad(() => (d.length >= 2 ? api.get(`/patients?q=${encodeURIComponent(d)}`) : Promise.resolve([])), [d]);
  return (
    <div>
      <Field label="Find the patient"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mobile, Patient ID or name" autoFocus /></Field>
      {d.length >= 2 && (
        <Table
          rows={res.data || []} empty={<>No patient found. <Link to="/patients/new">Register a new patient</Link></>}
          cols={[
            { h: 'Patient ID', r: (p) => <Pid>{p.patient_code}</Pid> }, { h: 'Name', r: (p) => <b>{p.full_name}</b> },
            { h: 'Mobile', r: (p) => p.mobile }, { h: 'Village', r: (p) => p.village },
            { h: '', r: (p) => <button className="btn sm" onClick={() => onPick(p)}>Select</button> },
          ]}
        />
      )}
    </div>
  );
}

function Payment({ visit, onPaid, onCancelled }) {
  const [method, setMethod] = useState('');
  const [ref, setRef] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const fee = visit.bill?.items?.find((i) => i.category === 'consultation');

  const pay = async () => {
    if (!method) { setErr('Please choose a payment method.'); return; }
    setBusy(true); setErr('');
    try { onPaid(await api.post(`/visits/${visit.id}/pay`, { method, reference: ref })); } catch (e) { setErr(e.message); setBusy(false); }
  };
  const cancel = async () => {
    setBusy(true);
    try { await api.post(`/visits/${visit.id}/cancel`); onCancelled(); } catch (e) { setErr(e.message); setAsk(false); setBusy(false); }
  };

  return (
    <div className="card" style={{ maxWidth: 680 }}>
      <h2>Consultation Payment</h2>
      <Alert>{err}</Alert>
      <dl className="kv mb">
        <dt>Patient</dt><dd>{visit.patient.full_name}</dd>
        <dt>Patient ID</dt><dd><Pid>{visit.patient.patient_code}</Pid></dd>
        <dt>Case</dt><dd>{CASE[visit.case_type]} Case {visit.is_emergency && <span className="badge red">EMERGENCY</span>}</dd>
        <dt>Doctor</dt><dd>{visit.doctor_name}</dd>
        <dt>Consultation Fee</dt><dd style={{ fontSize: 24, color: 'var(--navy)', fontWeight: 700 }}>{money(fee?.amount)}</dd>
      </dl>
      <div className="bold mb" style={{ color: 'var(--navy)' }}>Payment Method</div>
      <div className="radio mb">
        {METHODS.map((m) => (
          <label key={m} className={method === m ? 'on' : ''}><input type="radio" name="m" checked={method === m} onChange={() => setMethod(m)} />{m}</label>
        ))}
      </div>
      {method && method !== 'Cash' && <Field label={method === 'UPI' ? 'UPI Transaction ID (optional)' : 'Card last 4 digits / slip no. (optional)'}><input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={40} /></Field>}
      <div className="gap">
        <button className="btn ok lg" onClick={pay} disabled={busy}>{busy ? 'Processing…' : 'PAY & GENERATE TOKEN'}</button>
        <button className="btn danger" onClick={() => setAsk(true)} disabled={busy}>Cancel visit</button>
      </div>
      {ask && <Confirm title="Cancel this visit?" text="The visit will be cancelled and no payment will be taken." confirmLabel="Cancel visit" danger busy={busy} onYes={cancel} onClose={() => setAsk(false)} />}
    </div>
  );
}

function TokenCard({ visit, payment }) {
  const [err, setErr] = useState('');
  const { settings } = useAuth();
  const nav = useNavigate();
  const pdf = (path) => openFile(path).catch((e) => setErr(e.message));
  return (
    <div className="card" style={{ maxWidth: 560 }}>
      <Alert kind="ok">Payment received. Receipt <b>{payment.receipt_no}</b> generated.</Alert>
      <Alert>{err}</Alert>
      <div className="token">
        <div className="muted bold">{(settings.hospital_name || 'MANAV HOSPITAL').toUpperCase()}</div>
        <div className="muted">TOKEN</div>
        <div className="n">{token3(visit.token_no)}</div>
        <div className="bold">{visit.patient.full_name}</div>
        <div className="muted">{visit.patient.patient_code} · {visit.doctor_name}</div>
        <p className="muted" style={{ margin: '12px 0 0' }}>Please wait for your consultation.</p>
      </div>
      <div className="gap mt" style={{ justifyContent: 'center' }}>
        <button className="btn" onClick={() => pdf(`/visits/${visit.id}/token.pdf`)}><Printer size={16} /> Print Token</button>
        <button className="btn sec" onClick={() => pdf(`/billing/receipt/${payment.id}.pdf`)}><Printer size={16} /> Print Receipt</button>
        <button className="btn sec" onClick={() => nav('/queue')}>Go to Queue</button>
      </div>
    </div>
  );
}

export function VisitNew() {
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const { settings } = useAuth();
  const [patient, setPatient] = useState(null);
  const [type, setType] = useState(sp.get('type') === 'OLD' ? 'OLD' : 'NEW');
  const [doctorId, setDoctorId] = useState('');
  const [emergency, setEmergency] = useState(false);
  const [visit, setVisit] = useState(null);
  const [paid, setPaid] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const docs = useLoad(() => api.get('/doctors'), []);
  const patientId = sp.get('patient');
  const visitId = sp.get('visit');

  useEffect(() => { setType(sp.get('type') === 'OLD' ? 'OLD' : 'NEW'); }, [sp]);
  useEffect(() => { if (patientId) api.get(`/patients/${patientId}`).then(setPatient).catch((e) => setErr(e.message)); }, [patientId]);
  useEffect(() => { if (visitId) api.get(`/visits/${visitId}`).then(setVisit).catch((e) => setErr(e.message)); }, [visitId]);
  useEffect(() => { if (!doctorId && docs.data?.length === 1) setDoctorId(docs.data[0].id); }, [docs.data, doctorId]);

  const create = async () => {
    if (!doctorId) { setErr('Please select a doctor.'); return; }
    setBusy(true); setErr('');
    try { setVisit(await api.post('/visits', { patient_id: patient.id, case_type: type, doctor_id: doctorId, is_emergency: emergency })); } catch (e) {
      setErr(e.message);
      if (e.data?.code === 'ACTIVE_VISIT' && e.data.encounter_id) setVisit(null);
    } finally { setBusy(false); }
  };

  if (paid) return <><PageHead title="Token Generated" /><TokenCard visit={paid} payment={paid.payment} /></>;
  if (visit && visit.status === 'PAYMENT_PENDING') {
    return <><PageHead title="Collect Payment" sub="Step 2 of 2" /><Payment visit={visit} onPaid={setPaid} onCancelled={() => nav('/dashboard')} /></>;
  }
  if (visit) return <Alert kind="info">This visit is already paid (status: <Badge status={visit.status} />). <Link to="/queue">Go to queue</Link></Alert>;

  const fee = emergency ? settings.consultation_fee_emergency : type === 'NEW' ? settings.consultation_fee_new : settings.consultation_fee_old;
  return (
    <>
      <PageHead title="Create Visit" sub="Step 1 of 2 – choose the patient, case type and doctor" />
      <Alert>{err}</Alert>
      <div className="card" style={{ maxWidth: 760 }}>
        {!patient ? <PatientPicker onPick={setPatient} /> : (
          <>
            <div className="spread mb"><div><Pid>{patient.patient_code}</Pid> <b style={{ fontSize: 17 }}>{patient.full_name}</b><div className="muted small">{patient.mobile} · {patient.village}</div></div>
              {!patientId && <button className="btn sec sm" onClick={() => setPatient(null)}><Search size={14} /> Change patient</button>}</div>
            {patient.active_visit && <Alert kind="warn">This patient already has an active visit ({patient.active_visit.status.replace('_', ' ').toLowerCase()}). Please finish or cancel it first.</Alert>}
            <div className="bold mb" style={{ color: 'var(--navy)' }}>Select Case Type</div>
            <div className="seg mb">
              <button type="button" className={`btn lg sec ${type === 'NEW' ? 'on' : ''}`} onClick={() => setType('NEW')}>NEW CASE</button>
              <button type="button" className={`btn lg sec ${type === 'OLD' ? 'on' : ''}`} onClick={() => setType('OLD')}>OLD CASE</button>
            </div>
            <label className={`emg ${emergency ? 'on' : ''}`}>
              <input type="checkbox" checked={emergency} onChange={(e) => setEmergency(e.target.checked)} />
              <span><b>Emergency case</b> – fixed fee {money(settings.consultation_fee_emergency)}, goes to the front of the queue</span>
            </label>
            <Field label="Doctor" required>
              <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)}>
                <option value="">Select doctor…</option>
                {(docs.data || []).map((d) => <option key={d.id} value={d.id}>{d.name}{d.specialization ? ` – ${d.specialization}` : ''}</option>)}
              </select>
            </Field>
            <div className={`alert ${emergency ? 'err' : 'info'}`}>{emergency ? 'Emergency' : `Consultation fee for a ${CASE[type].toLowerCase()} case`} fee: <b>{money(fee)}</b></div>
            <button className="btn lg" onClick={create} disabled={busy || !!patient.active_visit}>{busy ? 'Creating…' : 'Create Visit'}</button>
          </>
        )}
      </div>
    </>
  );
}

export function Queue() {
  const { user } = useAuth();
  const q = useLoad(() => api.get('/queue'), [], 10000);
  const wait = (q.data || []).filter((r) => r.status === 'WAITING').length;
  return (
    <>
      <PageHead title="Today's Queue" sub="Updates automatically every few seconds">
        <span className="badge yellow">{wait} waiting</span>
      </PageHead>
      <Alert>{q.error}</Alert>
      <div className="card">
        {q.loading && !q.data ? <Loading /> : (
          <Table
            rows={q.data || []} empty="No patients in the queue yet today."
            cols={[
              { h: 'Token', r: (r) => <b style={{ fontSize: 18 }}>{token3(r.token_no)}</b> },
              { h: 'Patient', r: (r) => <PatientLink p={r.patient} /> },
              { h: 'Patient ID', r: (r) => <Pid>{r.patient.patient_code}</Pid> },
              { h: 'Case', r: (r) => <CaseTag r={r} /> },
              { h: 'Doctor', r: (r) => r.doctor_name },
              { h: 'Time', r: (r) => fmtTime(r.time) },
              { h: 'Status', r: (r) => <Badge status={r.status} /> },
              ...(user.role === 'reception' ? [{ h: '', r: (r) => (['COMPLETED', 'ADMITTED'].includes(r.status) ? <Link className="btn sm sec" to={`/billing/${r.id}`}>Billing</Link> : null) }] : []),
            ]}
          />
        )}
      </div>
    </>
  );
}
