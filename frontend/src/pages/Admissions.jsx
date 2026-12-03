import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { api, openFile } from '../services/api';
import useLoad from '../hooks/useLoad';
import { useAuth } from '../hooks/useAuth';
import { money, fmtDate, isoToday, toInputDate } from '../utils/format';
import { Alert, Badge, Field, Loading, Modal, PageHead, PatientLink, Pid, Table } from '../components/ui';

export function AdmissionNew() {
  const nav = useNavigate();
  const reqs = useLoad(() => api.get('/admissions/requests'), [], 15000);
  const rooms = useLoad(() => api.get('/rooms'), []);
  const [sel, setSel] = useState(null);
  const [f, setF] = useState({ room_id: '', admitted_at: isoToday(), expected_discharge: '', daily_rate: '' });
  const [charges, setCharges] = useState([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const free = (rooms.data || []).filter((r) => r.status === 'AVAILABLE');
  const room = free.find((r) => r.id === f.room_id);

  const pick = (r) => { setSel(r); setErr(''); };
  const setRoom = (id) => { const r = free.find((x) => x.id === id); setF({ ...f, room_id: id, daily_rate: r ? r.rate : '' }); };
  const setCh = (i, k, v) => setCharges(charges.map((c, j) => (j === i ? { ...c, [k]: v } : c)));

  const submit = async (e) => {
    e.preventDefault();
    if (!f.room_id) { setErr('Please choose an available room.'); return; }
    setBusy(true); setErr('');
    try {
      const a = await api.post('/admissions', {
        encounter_id: sel.encounter_id, room_id: f.room_id, admitted_at: f.admitted_at, expected_discharge: f.expected_discharge,
        daily_rate: f.daily_rate, charges: charges.filter((c) => c.description || c.amount),
      });
      nav(`/admissions/${a.id}`);
    } catch (x) { setErr(x.message); rooms.reload(); } finally { setBusy(false); }
  };

  return (
    <>
      <PageHead title="New Admission" sub="Patients the doctor has asked to admit appear here." />
      <div className="card">
        <h2>Waiting for admission</h2>
        <Table
          rows={reqs.data || []} empty="No admission requests right now."
          cols={[
            { h: 'Patient ID', r: (r) => <Pid>{r.patient.patient_code}</Pid> }, { h: 'Patient', r: (r) => <PatientLink p={r.patient} /> },
            { h: 'Diagnosis', r: (r) => r.diagnosis || '–' }, { h: 'Doctor', r: (r) => r.doctor_name },
            { h: '', r: (r) => <button className={`btn sm ${sel?.encounter_id === r.encounter_id ? '' : 'sec'}`} onClick={() => pick(r)}>Admit Patient</button> },
          ]}
        />
      </div>
      {sel && (
        <form className="card" onSubmit={submit}>
          <h2>Admission details – {sel.patient.full_name}</h2>
          <Alert>{err}</Alert>
          <div className="row row3">
            <Field label="Patient ID"><input value={sel.patient.patient_code} readOnly /></Field>
            <Field label="Admission ID"><input value="Generated on admission" readOnly /></Field>
            <Field label="Admission date" required><input type="date" max={isoToday()} value={f.admitted_at} onChange={(e) => setF({ ...f, admitted_at: e.target.value })} required /></Field>
          </div>
          <div className="row row3">
            <Field label="Room (available only)" required>
              <select value={f.room_id} onChange={(e) => setRoom(e.target.value)}>
                <option value="">Select room…</option>
                {free.map((r) => <option key={r.id} value={r.id}>Room {r.room_no} · {r.ac} · {money(r.rate)}/day</option>)}
              </select>
            </Field>
            <Field label="Room type / AC"><input value={room ? `${room.room_type} · ${room.ac}` : '–'} readOnly /></Field>
            <Field label="Daily room charge (₹)"><input type="number" min="0" value={f.daily_rate} onChange={(e) => setF({ ...f, daily_rate: e.target.value })} /></Field>
          </div>
          <Field label="Expected discharge date"><input type="date" min={f.admitted_at} value={f.expected_discharge} onChange={(e) => setF({ ...f, expected_discharge: e.target.value })} style={{ maxWidth: 260 }} /></Field>
          <div className="bold mb" style={{ color: 'var(--navy)' }}>Additional charges (optional)</div>
          {charges.map((c, i) => (
            <div key={i} className="row" style={{ gridTemplateColumns: '2fr 1fr 1fr auto', alignItems: 'end', marginBottom: 8 }}>
              <input placeholder="Description (e.g. Procedure)" value={c.description} onChange={(e) => setCh(i, 'description', e.target.value)} />
              <input type="number" min="1" placeholder="Amount ₹" value={c.amount} onChange={(e) => setCh(i, 'amount', e.target.value)} />
              <select value={c.category} onChange={(e) => setCh(i, 'category', e.target.value)}><option value="other">Other charge</option><option value="doctor_fee">Doctor fee</option></select>
              <button type="button" className="btn danger sm" aria-label="Remove charge" onClick={() => setCharges(charges.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
            </div>
          ))}
          <button type="button" className="btn sec sm mb" onClick={() => setCharges([...charges, { description: '', amount: '', category: 'other' }])}><Plus size={15} /> Add charge</button>
          <div><button className="btn lg" disabled={busy}>{busy ? 'Admitting…' : 'Admit Patient & Assign Room'}</button></div>
        </form>
      )}
    </>
  );
}

export function AdmissionsCurrent() {
  const a = useLoad(() => api.get('/admissions'), [], 30000);
  return (
    <>
      <PageHead title="Current Admissions" sub="Patients currently admitted" />
      <Alert>{a.error}</Alert>
      <div className="card">
        {a.loading && !a.data ? <Loading /> : (
          <Table
            rows={a.data || []} empty="No patients are admitted right now."
            cols={[
              { h: 'Admission ID', r: (r) => <b>{r.admission_code}</b> }, { h: 'Patient', r: (r) => <PatientLink p={r.patient} /> },
              { h: 'Room', r: (r) => `${r.room.room_no} (${r.room.ac})` }, { h: 'Admitted', r: (r) => fmtDate(r.admitted_at) },
              { h: 'Expected discharge', r: (r) => fmtDate(r.expected_discharge) }, { h: 'Stay', r: (r) => `${r.length_of_stay} day${r.length_of_stay > 1 ? 's' : ''}` },
              { h: 'Room charges', num: true, r: (r) => money(r.room_charges) },
              { h: '', r: (r) => <Link className="btn sm" to={`/admissions/${r.id}`}>Open</Link> },
            ]}
          />
        )}
      </div>
    </>
  );
}

export function AdmissionDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const a = useLoad(() => api.get(`/admissions/${id}`), [id]);
  const [exp, setExp] = useState(null);
  const [err, setErr] = useState('');
  const d = a.data;
  if (a.loading && !d) return <Loading />;
  if (!d) return <Alert>{a.error}</Alert>;
  const encId = d.encounter?.id || d.encounter;
  const saveExp = async () => {
    try { await api.put(`/admissions/${id}`, { expected_discharge: exp }); setExp(null); a.reload(); } catch (e) { setErr(e.message); }
  };

  return (
    <>
      <PageHead title={`Admission ${d.admission_code}`} sub={<><Pid>{d.patient.patient_code}</Pid> {d.patient.full_name}</>}>
        <Badge status={d.status} />
        {user.role === 'reception' && d.status === 'ADMITTED' && <Link className="btn lg" to={`/billing/${encId}`}>Charges, Discharge & Final Bill</Link>}
        {d.status === 'DISCHARGED' && <button className="btn sec" onClick={() => openFile(`/billing/discharge/${d.id}.pdf`).catch((e) => setErr(e.message))}>Discharge Summary PDF</button>}
      </PageHead>
      <Alert>{err}</Alert>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h2>Stay details</h2>
          <dl className="kv">
            <dt>Patient</dt><dd>{d.patient.full_name}</dd>
            <dt>Admission ID</dt><dd>{d.admission_code}</dd>
            <dt>Room</dt><dd>{d.room.room_no}</dd>
            <dt>Type</dt><dd>{d.room.ac} · {d.room.room_type}</dd>
            <dt>Daily Charge</dt><dd>{money(d.daily_rate)}</dd>
            <dt>Admission Date</dt><dd>{fmtDate(d.admitted_at)}</dd>
            <dt>Expected Discharge</dt>
            <dd>{exp === null ? <>{fmtDate(d.expected_discharge)} {user.role === 'reception' && d.status === 'ADMITTED' && <button className="btn sm sec" onClick={() => setExp(toInputDate(d.expected_discharge))}>Change</button>}</>
              : <span className="gap"><input type="date" style={{ width: 170, margin: 0 }} value={exp} onChange={(e) => setExp(e.target.value)} /><button className="btn sm" onClick={saveExp}>Save</button><button className="btn sm sec" onClick={() => setExp(null)}>Cancel</button></span>}</dd>
            <dt>Length of Stay</dt><dd>{d.length_of_stay} day{d.length_of_stay > 1 ? 's' : ''}</dd>
            <dt>Room Charges</dt><dd><b>{money(d.room_charges)}</b></dd>
            <dt>Doctor</dt><dd>{d.doctor_name}</dd>
            <dt>Diagnosis</dt><dd>{d.diagnosis || '–'}</dd>
          </dl>
        </div>
        <div className="card">
          <h2>Bill so far</h2>
          <Table
            rows={d.bill?.items || []} empty="No charges yet."
            cols={[{ h: 'Item', r: (i) => i.description }, { h: 'Amount', num: true, r: (i) => money(i.amount) }, { h: 'Status', r: (i) => <Badge status={i.status} /> }]}
            foot={d.bill && <>
              <tr className="total"><td>Total</td><td className="num">{money(d.bill.total)}</td><td /></tr>
              <tr><td>Paid</td><td className="num">{money(d.bill.paid)}</td><td /></tr>
              <tr><td><b>Outstanding</b></td><td className="num"><b style={{ color: d.bill.outstanding ? 'var(--red)' : 'var(--green)' }}>{money(d.bill.outstanding)}</b></td><td /></tr>
            </>}
          />
        </div>
      </div>
    </>
  );
}

function RoomForm({ initial, onDone, onClose }) {
  const [f, setF] = useState({ room_no: '', room_type: 'General', ac: 'Non-AC', rate: '', ...(initial || {}) });
  const [err, setErr] = useState('');
  const save = async () => {
    try { initial ? await api.put(`/rooms/${initial.id}`, f) : await api.post('/rooms', f); onDone(); } catch (e) { setErr(e.message); }
  };
  return (
    <Modal title={initial ? `Edit Room ${initial.room_no}` : 'Add Room'} onClose={onClose} actions={<><button className="btn sec" onClick={onClose}>Cancel</button><button className="btn" onClick={save}>Save Room</button></>}>
      <Alert>{err}</Alert>
      <div className="row">
        <Field label="Room number" required><input value={f.room_no} onChange={(e) => setF({ ...f, room_no: e.target.value })} /></Field>
        <Field label="Room type"><input value={f.room_type} onChange={(e) => setF({ ...f, room_type: e.target.value })} placeholder="General, Private, ICU…" /></Field>
      </div>
      <div className="row">
        <Field label="AC / Non-AC"><select value={f.ac} onChange={(e) => setF({ ...f, ac: e.target.value })}><option>AC</option><option>Non-AC</option></select></Field>
        <Field label="Rate per day (₹)" required><input type="number" min="0" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

export function Rooms() {
  const { user } = useAuth();
  const r = useLoad(() => api.get('/rooms'), [], 20000);
  const [modal, setModal] = useState(null);
  const [err, setErr] = useState('');
  const isAdmin = user.role === 'admin';
  const setStatus = async (room, status) => {
    try { await api.put(`/rooms/${room.id}`, { status }); r.reload(); } catch (e) { setErr(e.message); }
  };
  return (
    <>
      <PageHead title="Rooms" sub="Occupied rooms cannot be assigned to another patient.">
        {isAdmin && <button className="btn" onClick={() => setModal({})}><Plus size={16} /> Add Room</button>}
      </PageHead>
      <Alert>{err || r.error}</Alert>
      <div className="card">
        <Table
          rows={r.data || []} empty="No rooms have been added yet."
          cols={[
            { h: 'Room', r: (x) => <b>{x.room_no}</b> }, { h: 'Type', r: (x) => `${x.ac} · ${x.room_type}` }, { h: 'Rate/Day', num: true, r: (x) => money(x.rate) },
            { h: 'Status', r: (x) => <Badge status={x.status} /> },
            { h: 'Patient', r: (x) => (x.patient ? <Link to={`/admissions/${x.admission_id}`}>{x.patient.full_name}</Link> : '–') },
            ...(isAdmin ? [{ h: '', r: (x) => (
              <span className="gap">
                <button className="btn sm sec" onClick={() => setModal(x)}>Edit</button>
                {x.status !== 'OCCUPIED' && <button className="btn sm sec" onClick={() => setStatus(x, x.status === 'MAINTENANCE' ? 'AVAILABLE' : 'MAINTENANCE')}>{x.status === 'MAINTENANCE' ? 'Mark available' : 'Maintenance'}</button>}
              </span>) }] : []),
          ]}
        />
      </div>
      {modal && <RoomForm initial={modal.id ? modal : null} onClose={() => setModal(null)} onDone={() => { setModal(null); r.reload(); }} />}
    </>
  );
}
