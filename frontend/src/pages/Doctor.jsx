import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BedDouble, FileUp, PhoneCall, Plus, Save, Trash2, CheckCircle2 } from 'lucide-react';
import { api, openFile } from '../services/api';
import useLoad from '../hooks/useLoad';
import { useAuth } from '../hooks/useAuth';
import { fmtDate, fmtTime, isoToday, token3, CASE } from '../utils/format';
import { Alert, Badge, CaseTag, Confirm, Field, Loading, PageHead, PatientLink, Pid, Stat, Table } from '../components/ui';
import AiPanel from '../components/AiPanel';
import { VoiceField } from '../components/VoiceField';

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good Morning' : h < 17 ? 'Good Afternoon' : 'Good Evening'; };

export function DoctorHome() {
  const { user } = useAuth();
  const nav = useNavigate();
  const d = useLoad(() => api.get('/doctor/dashboard'), [], 15000);
  const q = useLoad(() => api.get('/queue'), [], 10000);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const s = d.data;

  const next = async () => {
    setBusy(true); setErr('');
    try { const v = await api.post('/doctor/call-next'); nav(`/doctor/consultation/${v.id}`); } catch (e) {
      setErr(e.message);
      if (e.data?.encounter_id) nav(`/doctor/consultation/${e.data.encounter_id}`);
    } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title={`${greet()}, ${user.name}`} sub="Your consultations for today">
        <button className="btn lg" onClick={next} disabled={busy}><PhoneCall size={18} /> {busy ? 'Calling…' : 'Call Next Patient'}</button>
      </PageHead>
      <Alert>{err}</Alert>
      <div className="stats">
        <Stat label="Today's Patients" value={s?.today_patients ?? '–'} />
        <Stat label="Waiting" value={s?.waiting ?? '–'} tone="warn" />
        <Stat label="Completed" value={s?.completed ?? '–'} tone="good" />
        <Stat label="Follow-ups Today" value={s?.followups ?? '–'} tone="info" />
      </div>
      <div className="card">
        <h2>Today's Queue</h2>
        {q.loading && !q.data ? <Loading /> : (
          <Table
            rows={q.data || []} empty="No patients in your queue yet."
            cols={[
              { h: 'Token', r: (r) => <b style={{ fontSize: 18 }}>{token3(r.token_no)}</b> },
              { h: 'Patient', r: (r) => <PatientLink p={r.patient} /> },
              { h: 'Case', r: (r) => <CaseTag r={r} /> },
              { h: 'Time', r: (r) => fmtTime(r.time) },
              { h: 'Status', r: (r) => <Badge status={r.status} /> },
              { h: '', r: (r) => (r.status === 'WAITING' ? <button className="btn sm" onClick={async () => { try { await api.post(`/doctor/encounters/${r.id}/start`); nav(`/doctor/consultation/${r.id}`); } catch (e) { setErr(e.message); } }}>Start Consultation</button>
                : <Link className="btn sm sec" to={`/doctor/consultation/${r.id}`}>{r.status === 'IN_CONSULTATION' ? 'Continue' : 'View'}</Link>) },
            ]}
          />
        )}
      </div>
    </>
  );
}

const blankMed = () => ({ name: '', dosage: '', frequency: '', duration: '', k: Math.random() });

export function Consultation() {
  const { id } = useParams();
  const nav = useNavigate();
  const e = useLoad(() => api.get(`/doctor/encounters/${id}`), [id]);
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [rep, setRep] = useState({ report_type: '', report_date: isoToday() });
  const fileRef = useRef();
  const enc = e.data;
  const hist = useLoad(() => (enc ? api.get(`/patients/${enc.patient.id}/history`) : Promise.resolve(null)), [enc?.patient?.id]);

  useEffect(() => {
    if (!enc || f) return;
    const c = enc.consultation || {};
    setF({
      symptoms: c.symptoms || '', vitals: { bp: '', temperature: '', pulse: '', spo2: '', weight: '', ...(c.vitals || {}) },
      diagnosis: c.diagnosis || '', notes: c.notes || '', followup_date: c.followup_date || '', admit: !!(c.admit_recommended || enc.admission_requested),
      medicines: enc.medicines?.length ? enc.medicines.map((m) => ({ ...m, k: m._id || Math.random() })) : [blankMed()],
    });
  }, [enc, f]);

  if (e.loading && !enc) return <Loading />;
  if (!enc) return <Alert>{e.error}</Alert>;
  if (!f) return <Loading />;
  const locked = enc.status !== 'IN_CONSULTATION';
  const set = (k) => (ev) => setF({ ...f, [k]: ev.target.value });
  const setVital = (k) => (ev) => setF({ ...f, vitals: { ...f.vitals, [k]: ev.target.value } });
  const setMed = (i, k, v) => setF({ ...f, medicines: f.medicines.map((m, j) => (j === i ? { ...m, [k]: v } : m)) });
  const body = () => ({ ...f, medicines: f.medicines.filter((m) => m.name.trim()).map(({ name, dosage, frequency, duration }) => ({ name, dosage, frequency, duration })) });

  const save = async () => {
    setBusy('save'); setMsg({});
    try { await api.put(`/doctor/encounters/${id}`, body()); setMsg({ kind: 'ok', text: 'Consultation saved.' }); } catch (x) { setMsg({ kind: 'err', text: x.message || 'We couldn\'t save the consultation. Please try again.' }); } finally { setBusy(''); }
  };
  const complete = async () => {
    setBusy('done'); setMsg({});
    try { await api.post(`/doctor/encounters/${id}/complete`, body()); nav('/doctor', { replace: true }); } catch (x) { setMsg({ kind: 'err', text: x.message }); setConfirm(false); setBusy(''); }
  };
  const upload = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) { setMsg({ kind: 'err', text: 'Please choose a PDF, JPG or PNG file to upload.' }); return; }
    if (!rep.report_type.trim()) { setMsg({ kind: 'err', text: 'Please enter the report type (for example Blood Report).' }); return; }
    const fd = new FormData();
    fd.append('file', file); fd.append('report_type', rep.report_type); fd.append('report_date', rep.report_date);
    setBusy('up'); setMsg({});
    try {
      await api.post(`/doctor/encounters/${id}/reports`, fd);
      fileRef.current.value = ''; setRep({ report_type: '', report_date: isoToday() }); e.reload();
      setMsg({ kind: 'ok', text: 'Report uploaded. It will be added to the AI history shortly.' });
    } catch (x) { setMsg({ kind: 'err', text: x.message || 'The report could not be uploaded. Please try again.' }); } finally { setBusy(''); }
  };

  const p = enc.patient;
  const vitalFields = [['bp', 'BP (mmHg)'], ['temperature', 'Temp (°F)'], ['pulse', 'Pulse (/min)'], ['spo2', 'SpO2 (%)'], ['weight', 'Weight (kg)']];
  const prev = (hist.data?.visits || []).filter((v) => v.id !== enc.id);

  return (
    <>
      <PageHead title={`Token ${token3(enc.token_no)} · ${p.full_name}`} sub={<><Pid>{p.patient_code}</Pid> · {p.age_display ?? '–'} yrs · {p.gender} · {p.mobile} · {p.village}</>}>
        <Badge status={enc.status} /> <Link className="btn sec" to="/doctor">Back to queue</Link>
      </PageHead>
      {locked && <Alert kind="info">This consultation is {enc.status === 'WAITING' ? 'not started yet' : 'completed and can no longer be edited'}.</Alert>}
      {msg.text && <Alert kind={msg.kind}>{msg.text}</Alert>}

      <div className="grid" style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)', alignItems: 'start' }}>
        <div>
          <div className="card">
            <h2>Today's Visit</h2>
            <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0 }}>
              <VoiceField multiline label="Symptoms" value={f.symptoms} onChange={(v) => setF((s) => ({ ...s, symptoms: v }))} />
              <div className="bold" style={{ color: 'var(--navy)' }}>Vitals</div>
              <div className="row row5 mt">{vitalFields.map(([k, l]) => <Field key={k} label={l}><input value={f.vitals[k]} onChange={setVital(k)} /></Field>)}</div>
              <VoiceField multiline label="Diagnosis" required value={f.diagnosis} onChange={(v) => setF((s) => ({ ...s, diagnosis: v }))} />
              <div className="bold mb" style={{ color: 'var(--navy)' }}>Medicines</div>
              {f.medicines.map((m, i) => (
                <div className="row row5" key={m.k} style={{ gridTemplateColumns: '2fr 1fr 1fr 1fr auto', alignItems: 'end', marginBottom: 8 }}>
                  <label className="f" style={{ margin: 0 }}>{i === 0 && 'Medicine'}<input placeholder="Medicine" value={m.name} onChange={(ev) => setMed(i, 'name', ev.target.value)} /></label>
                  <label className="f" style={{ margin: 0 }}>{i === 0 && 'Dosage'}<input placeholder="500 mg" value={m.dosage} onChange={(ev) => setMed(i, 'dosage', ev.target.value)} /></label>
                  <label className="f" style={{ margin: 0 }}>{i === 0 && 'Frequency'}<input placeholder="1-0-1" value={m.frequency} onChange={(ev) => setMed(i, 'frequency', ev.target.value)} /></label>
                  <label className="f" style={{ margin: 0 }}>{i === 0 && 'Duration'}<input placeholder="5 days" value={m.duration} onChange={(ev) => setMed(i, 'duration', ev.target.value)} /></label>
                  <button type="button" className="btn danger sm" aria-label="Remove medicine" onClick={() => setF({ ...f, medicines: f.medicines.length > 1 ? f.medicines.filter((_, j) => j !== i) : [blankMed()] })}><Trash2 size={15} /></button>
                </div>
              ))}
              <button type="button" className="btn sec sm mb" onClick={() => setF({ ...f, medicines: [...f.medicines, blankMed()] })}><Plus size={15} /> Add Medicine</button>
              <VoiceField multiline label="Doctor Notes" value={f.notes} onChange={(v) => setF((s) => ({ ...s, notes: v }))} />
              <div className="row">
                <Field label="Follow-up Date"><input type="date" min={isoToday()} value={f.followup_date} onChange={set('followup_date')} /></Field>
                <label className="f" style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 24 }}>
                  <input type="checkbox" style={{ width: 20, height: 20, margin: 0 }} checked={f.admit} onChange={(ev) => setF({ ...f, admit: ev.target.checked })} />
                  <span><BedDouble size={16} style={{ verticalAlign: -3 }} /> Admit Patient (send to reception)</span>
                </label>
              </div>
              <div className="gap">
                <button type="button" className="btn sec lg" onClick={save} disabled={!!busy}><Save size={17} /> {busy === 'save' ? 'Saving…' : 'Save Consultation'}</button>
                <button type="button" className="btn ok lg" onClick={() => (f.diagnosis.trim() ? setConfirm(true) : setMsg({ kind: 'err', text: 'Please enter a diagnosis before completing the consultation.' }))} disabled={!!busy}><CheckCircle2 size={17} /> Complete Consultation</button>
              </div>
            </fieldset>
          </div>

          <div className="card">
            <h2>Medical Reports</h2>
            {!['IN_CONSULTATION', 'COMPLETED'].includes(enc.status) ? <div className="muted">Start the consultation to upload reports.</div> : (
              <div className="row row3" style={{ alignItems: 'end' }}>
                <Field label="Report type"><input placeholder="Blood Report, X-Ray…" value={rep.report_type} onChange={(ev) => setRep({ ...rep, report_type: ev.target.value })} /></Field>
                <Field label="Report date"><input type="date" max={isoToday()} value={rep.report_date} onChange={(ev) => setRep({ ...rep, report_date: ev.target.value })} /></Field>
                <Field label="File (PDF, JPG, PNG – max 15 MB)"><input ref={fileRef} type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" /></Field>
              </div>
            )}
            {['IN_CONSULTATION', 'COMPLETED'].includes(enc.status) && <button className="btn mb" onClick={upload} disabled={!!busy}><FileUp size={16} /> {busy === 'up' ? 'Uploading…' : 'Upload Report'}</button>}
            <Table
              rows={enc.reports || []} empty="No reports uploaded for this visit."
              cols={[{ h: 'Report', r: (r) => <b>{r.report_type}</b> }, { h: 'Date', r: (r) => fmtDate(r.report_date) }, { h: 'File', r: (r) => r.original_name },
                { h: '', r: (r) => <button className="btn sm sec" onClick={() => openFile(`/reports/${r.id}/file`).catch((x) => setMsg({ kind: 'err', text: x.message }))}>View</button> }]}
            />
          </div>
        </div>

        <div>
          <div className="card">
            <h2>Previous Visits</h2>
            {hist.loading && !hist.data ? <Loading /> : prev.length ? prev.slice(0, 6).map((v) => (
              <div className="visit" key={v.id}>
                <div className="d">{fmtDate(v.date)} <span className="muted small" style={{ fontWeight: 400 }}>{v.doctor_name}</span></div>
                <div className="small">{v.diagnosis || v.symptoms || '–'}</div>
                {v.medicines?.length > 0 && <div className="small muted">Rx: {v.medicines.map((m) => m.name).join(', ')}</div>}
              </div>
            )) : <div className="muted">First visit – no history yet.</div>}
          </div>
          <div className="card">
            <h2>Previous Reports</h2>
            {(hist.data?.reports || []).length ? hist.data.reports.map((r) => (
              <div className="spread small" key={r.id} style={{ marginBottom: 8 }}>
                <span><b>{r.report_type}</b> – {fmtDate(r.report_date)}</span>
                <button className="btn sm sec" onClick={() => openFile(`/reports/${r.id}/file`).catch((x) => setMsg({ kind: 'err', text: x.message }))}>View PDF</button>
              </div>
            )) : <div className="muted">No previous reports.</div>}
          </div>
          <AiPanel patientId={p.id} />
        </div>
      </div>
      {confirm && (
        <Confirm title="Complete consultation?" confirmLabel="Complete" busy={busy === 'done'} onYes={complete} onClose={() => setConfirm(false)}
          text={f.admit ? 'The consultation will be closed and the patient will be sent to reception for admission.' : 'The consultation will be closed and sent to reception for billing. It can no longer be edited.'} />
      )}
    </>
  );
}
