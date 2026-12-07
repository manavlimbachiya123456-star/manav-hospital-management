import { useState } from 'react';
import { Link, useNavigate, useParams, useLocation } from 'react-router-dom';
import { FileClock, FilePlus, Pencil, Search } from 'lucide-react';
import { api, openFile } from '../services/api';
import useLoad from '../hooks/useLoad';
import { useAuth } from '../hooks/useAuth';
import { fmtDate, fmtDateTime, isoToday, token3, CASE } from '../utils/format';
import { Alert, Badge, Field, Loading, Modal, PageHead, Pid, Table, useDebounced } from '../components/ui';
import AiPanel from '../components/AiPanel';
import { VoiceField } from '../components/VoiceField';

const EMPTY = { full_name: '', gender: '', mobile: '', village: '', address: '', age: '', dob: '' };

function PatientForm({ initial = EMPTY, onSaved, submitLabel, existingId, onCancel }) {
  const [f, setF] = useState({ ...EMPTY, ...initial, age: initial.age ?? '', dob: initial.dob ?? '' });
  const [errs, setErrs] = useState({});
  const [msg, setMsg] = useState('');
  const [dup, setDup] = useState(null);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErrs({}); setMsg(''); setDup(null);
    try {
      const body = { ...f, age: f.dob ? '' : f.age };
      const p = existingId ? await api.put(`/patients/${existingId}`, body) : await api.post('/patients', body);
      onSaved(p);
    } catch (x) {
      setErrs(x.errors || {}); setMsg(x.message);
      if (x.data?.code === 'DUPLICATE_PATIENT') setDup(x.data.patient);
    } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} noValidate>
      <Alert>{msg}</Alert>
      {dup && <div className="mb"><button type="button" className="btn sec" onClick={() => nav(`/patients/${dup.id}`)}>Open existing patient {dup.patient_code}</button></div>}
      <VoiceField label="Full Name" required error={errs.full_name} title value={f.full_name} onChange={(v) => setF((s) => ({ ...s, full_name: v }))} autoFocus />
      <Field label="Gender" required error={errs.gender}>
        <div className="seg">
          {['Male', 'Female'].map((g) => (
            <button key={g} type="button" className={`btn sec ${f.gender === g ? 'on' : ''}`} onClick={() => setF({ ...f, gender: g })}>{g}</button>
          ))}
        </div>
      </Field>
      <div className="row">
        <Field label="Mobile Number" required error={errs.mobile}><input inputMode="numeric" maxLength={10} value={f.mobile} onChange={set('mobile')} placeholder="10-digit mobile" /></Field>
        <VoiceField label="Village" required error={errs.village} title value={f.village} onChange={(v) => setF((s) => ({ ...s, village: v }))} />
      </div>
      <div className="row">
        <Field label="Age (years)" error={errs.age}><input type="number" min="0" max="120" value={f.age} onChange={set('age')} disabled={!!f.dob} /></Field>
        <Field label="…or Date of Birth" error={errs.dob}><input type="date" max={isoToday()} value={f.dob} onChange={set('dob')} /></Field>
      </div>
      <Field label="Address"><textarea value={f.address} onChange={set('address')} /></Field>
      <div className="gap">
        <button className="btn lg" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button>
        {onCancel && <button type="button" className="btn sec lg" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}

export function PatientNew() {
  const nav = useNavigate();
  return (
    <>
      <PageHead title="Patient Registration" sub="Search first to avoid duplicate records.">
        <Link className="btn sec" to="/patients"><Search size={16} /> Search existing patient</Link>
      </PageHead>
      <div className="card" style={{ maxWidth: 760 }}>
        <div className="gap mb"><span>Patient ID: <Pid>Generated on registration</Pid></span><span className="muted">Registration Date: <b>{fmtDate(new Date())}</b></span></div>
        <h2>Patient Information</h2>
        <PatientForm submitLabel="Register Patient" onSaved={(p) => nav(`/patients/${p.id}`, { state: { created: true } })} />
      </div>
    </>
  );
}

export function PatientSearch({ history }) {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const d = useDebounced(q.trim(), 300);
  const res = useLoad(() => api.get(`/patients?q=${encodeURIComponent(d)}`), [d]);
  return (
    <>
      <PageHead title={history ? 'Patient History' : user.role === 'doctor' ? 'Patients & Medical History' : 'Search Patient'} sub="Search by mobile number, Patient ID or name.">
        {user.role === 'reception' && <Link className="btn" to="/patients/new">New Patient</Link>}
      </PageHead>
      <div className="card">
        <label className="f"><Search size={14} style={{ verticalAlign: -2 }} /> Search
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mobile number, Patient ID (P-000125) or name" autoFocus />
        </label>
        <Alert>{res.error}</Alert>
        {res.loading && !res.data ? <Loading /> : (
          <Table
            rows={res.data || []} empty={d ? 'No matching patient found. You can register a new patient.' : 'No patients registered yet.'}
            cols={[
              { h: 'Patient ID', r: (p) => <Pid>{p.patient_code}</Pid> },
              { h: 'Name', r: (p) => <b>{p.full_name}</b> },
              { h: 'Mobile', r: (p) => p.mobile },
              { h: 'Village', r: (p) => p.village },
              { h: 'Last Visit', r: (p) => fmtDate(p.last_visit) },
              { h: 'Status', r: (p) => (p.current_status ? <Badge status={p.current_status} /> : <span className="muted">–</span>) },
              { h: 'Action', r: (p) => <Link className="btn sm" to={`/patients/${p.id}`}>Open Patient</Link> },
            ]}
          />
        )}
      </div>
    </>
  );
}

function Visit({ v, clinical }) {
  return (
    <div className="visit">
      <div className="d">{fmtDate(v.date)} <span className="muted small" style={{ fontWeight: 400 }}>· {v.is_emergency ? 'Emergency · ' : ''}{CASE[v.case_type]} case · Token {token3(v.token_no)} · {v.doctor_name}</span> <Badge status={v.status} /></div>
      {v.admission && <div className="small">Admission <b>{v.admission.code}</b> · Room {v.admission.room_no} · <Badge status={v.admission.status} /></div>}
      {clinical && (
        <div className="small" style={{ marginTop: 4 }}>
          {v.symptoms && <div><b>Symptoms:</b> {v.symptoms}</div>}
          {v.diagnosis && <div><b>Diagnosis:</b> {v.diagnosis}</div>}
          {v.medicines?.length > 0 && <div><b>Medicines:</b> {v.medicines.map((m) => `${m.name} ${m.dosage || ''} ${m.frequency || ''} × ${m.duration || ''}`.replace(/\s+/g, ' ').trim()).join('; ')}</div>}
          {v.notes && <div><b>Notes:</b> {v.notes}</div>}
          {v.followup_date && <div><b>Follow-up:</b> {fmtDate(v.followup_date)}</div>}
        </div>
      )}
    </div>
  );
}

export function PatientProfile() {
  const { id } = useParams();
  const { user } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  const p = useLoad(() => api.get(`/patients/${id}`), [id]);
  const h = useLoad(() => api.get(`/patients/${id}/history`), [id]);
  const [edit, setEdit] = useState(false);
  const [err, setErr] = useState('');
  const clinical = user.role !== 'reception';
  const pt = p.data;
  if (p.loading && !pt) return <Loading />;
  if (!pt) return <Alert>{p.error}</Alert>;
  const av = pt.active_visit;

  return (
    <>
      <PageHead title={pt.full_name} sub={<><Pid>{pt.patient_code}</Pid> · {pt.gender} · {pt.age_display ?? '–'} yrs</>}>
        {user.role === 'reception' && (
          <>
            <button className="btn sec" onClick={() => setEdit(true)}><Pencil size={16} /> Edit</button>
            <Link className="btn lg" to={`/visits/new?type=NEW&patient=${pt.id}`}><FilePlus size={18} /> New Case</Link>
            <Link className="btn sec lg" to={`/visits/new?type=OLD&patient=${pt.id}`}><FileClock size={18} /> Old Case</Link>
          </>
        )}
      </PageHead>
      {loc.state?.created && <Alert kind="ok">Patient registered successfully. You can now create a visit.</Alert>}
      <Alert>{err}</Alert>
      {av && (
        <div className="alert info spread">
          <span>Active visit: <Badge status={av.status} /> {av.token_no ? `Token ${token3(av.token_no)}` : ''}</span>
          {av.status === 'PAYMENT_PENDING' && user.role === 'reception' && <Link className="btn sm" to={`/visits/new?visit=${av.id}`}>Collect payment</Link>}
          {['COMPLETED', 'ADMITTED'].includes(av.status) && user.role === 'reception' && <Link className="btn sm" to={`/billing/${av.id}`}>Open bill</Link>}
        </div>
      )}
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h2>Patient Details</h2>
          <dl className="kv">
            <dt>Patient ID</dt><dd>{pt.patient_code}</dd>
            <dt>Mobile</dt><dd>{pt.mobile}</dd>
            <dt>Village</dt><dd>{pt.village}</dd>
            <dt>Address</dt><dd>{pt.address || '–'}</dd>
            <dt>Registered</dt><dd>{fmtDate(pt.created_at)}</dd>
          </dl>
        </div>
        <div className="card">
          <h2>Visit History</h2>
          {h.loading && !h.data ? <Loading /> : h.data?.visits.length ? h.data.visits.map((v) => <Visit key={v.id} v={v} clinical={clinical} />) : <div className="muted">No completed visits yet.</div>}
        </div>
      </div>
      {clinical && h.data && (
        <div className="card">
          <h2>Previous Reports</h2>
          <Table
            rows={h.data.reports} empty="No reports uploaded yet."
            cols={[
              { h: 'Report', r: (r) => <b>{r.report_type}</b> },
              { h: 'Date', r: (r) => fmtDate(r.report_date) },
              { h: 'Uploaded by', r: (r) => r.uploaded_by?.full_name || '–' },
              { h: 'Uploaded', r: (r) => fmtDateTime(r.created_at) },
              { h: '', r: (r) => <button className="btn sm sec" onClick={() => openFile(`/reports/${r.id}/file`).catch((e) => setErr(e.message))}>View</button> },
            ]}
          />
        </div>
      )}
      {user.role === 'doctor' && <div className="mt"><AiPanel patientId={pt.id} /></div>}
      {edit && (
        <Modal title="Edit Patient" onClose={() => setEdit(false)}>
          <PatientForm initial={pt} existingId={pt.id} submitLabel="Save Changes" onCancel={() => setEdit(false)} onSaved={() => { setEdit(false); p.reload(); nav(0); }} />
        </Modal>
      )}
    </>
  );
}
