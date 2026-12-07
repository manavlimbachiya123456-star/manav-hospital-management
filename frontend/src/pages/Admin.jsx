import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api } from '../services/api';
import useLoad from '../hooks/useLoad';
import { useAuth } from '../hooks/useAuth';
import { money, fmtDateTime } from '../utils/format';
import { Alert, Badge, Field, Loading, Modal, PageHead, Stat, Table, useDebounced } from '../components/ui';
import { BarChart, Donut } from '../components/Charts';

export function AdminDashboard() {
  const d = useLoad(() => api.get('/dashboard/admin'), [], 30000);
  const x = d.data;
  if (d.loading && !x) return <Loading />;
  if (!x) return <Alert>{d.error}</Alert>;
  const c = x.cards; const rev = x.revenue;
  const rows = [['Consultation revenue', 'consultation'], ['Doctor fees', 'doctor_fee'], ['Room revenue', 'room'], ['Other services', 'other']];
  return (
    <>
      <PageHead title="Hospital Dashboard" sub="Overview of today's activity and revenue" />
      <div className="stats">
        <Stat label="Today's Patients" value={c.today_patients} /><Stat label="Today's Consultations" value={c.today_consultations} />
        <Stat label="Today's Admissions" value={c.today_admissions} tone="info" /><Stat label="Current Occupancy" value={`${c.occupied_rooms} / ${c.total_rooms}`} tone="info" />
        <Stat label="Today's Collection" value={money(c.today_collection)} tone="good" /><Stat label="Pending Bills" value={money(c.pending_bills)} tone="warn" />
        <Stat label="Completed Visits" value={c.completed_visits} tone="good" />
      </div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card">
          <div className="spread"><h2>Revenue breakdown</h2><Link to="/admin/revenue">Monthly analysis →</Link></div>
          <Table
            rows={rows.map(([label, k]) => ({ id: k, label, today: rev.today[k], month: rev.month[k] }))}
            cols={[{ h: 'Source', r: (r) => r.label }, { h: 'Today', num: true, r: (r) => money(r.today) }, { h: 'This month', num: true, r: (r) => money(r.month) }]}
            foot={<tr className="total"><td>Total revenue</td><td className="num">{money(rev.today.total)}</td><td className="num">{money(rev.month.total)}</td></tr>}
          />
          <div className="muted small mt">Revenue counts only items that have been paid.</div>
        </div>
        <div className="card"><h2>Room occupancy</h2><Donut data={x.charts.room_occupancy} /></div>
      </div>
      <div className="grid g2 mt" style={{ alignItems: 'start' }}>
        <div className="card"><h2>Daily patients (14 days)</h2><BarChart data={x.charts.daily_patients} /></div>
        <div className="card"><h2>Daily revenue (14 days)</h2><BarChart data={x.charts.daily_revenue} format={(v) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : v)} /></div>
      </div>
      <div className="card mt"><h2>OPD vs admitted patients (30 days)</h2><Donut data={x.charts.opd_vs_admitted} /></div>
    </>
  );
}

function DoctorForm({ initial, onDone, onClose }) {
  const [f, setF] = useState({ username: '', mobile: '', specialization: '', password: '', ...(initial || {}), full_name: initial?.name || '' });
  const [err, setErr] = useState('');
  const save = async () => {
    try {
      if (initial) await api.put(`/admin/doctors/${initial.id}`, { full_name: f.full_name, mobile: f.mobile, specialization: f.specialization, ...(f.password ? { password: f.password } : {}) });
      else await api.post('/admin/doctors', f);
      onDone();
    } catch (e) { setErr(e.message); }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title={initial ? 'Edit Doctor' : 'Add Doctor'} onClose={onClose} actions={<><button className="btn sec" onClick={onClose}>Cancel</button><button className="btn" onClick={save}>Save Doctor</button></>}>
      <Alert>{err}</Alert>
      <Field label="Full name (e.g. Dr. Patel)" required><input value={f.full_name} onChange={set('full_name')} /></Field>
      <div className="row">
        <Field label="Username" required><input value={f.username} onChange={set('username')} disabled={!!initial} /></Field>
        <Field label="Mobile"><input value={f.mobile || ''} onChange={set('mobile')} maxLength={10} /></Field>
      </div>
      <Field label="Specialization"><input value={f.specialization || ''} onChange={set('specialization')} /></Field>
      <Field label={initial ? 'New password (leave blank to keep)' : 'Password (min 8 characters)'} required={!initial}><input type="password" autoComplete="new-password" value={f.password} onChange={set('password')} /></Field>
    </Modal>
  );
}

export function AdminDoctors() {
  const r = useLoad(() => api.get('/admin/doctors'), []);
  const [modal, setModal] = useState(null);
  const [err, setErr] = useState('');
  const toggle = async (d) => { try { await api.put(`/admin/doctors/${d.id}`, { active: !d.active }); r.reload(); } catch (e) { setErr(e.message); } };
  return (
    <>
      <PageHead title="Doctors" sub="Inactive doctors cannot sign in or receive new patients."><button className="btn" onClick={() => setModal({})}><Plus size={16} /> Add Doctor</button></PageHead>
      <Alert>{err || r.error}</Alert>
      <div className="card">
        <Table rows={r.data || []} empty="No doctors yet."
          cols={[{ h: 'Name', r: (d) => <b>{d.name}</b> }, { h: 'Username', r: (d) => d.username }, { h: 'Specialization', r: (d) => d.specialization || '–' }, { h: 'Mobile', r: (d) => d.mobile || '–' },
            { h: 'Status', r: (d) => <Badge label={d.active ? 'Active' : 'Inactive'} tone={d.active ? 'green' : 'gray'} /> },
            { h: '', r: (d) => <span className="gap"><button className="btn sm sec" onClick={() => setModal(d)}>Edit</button><button className="btn sm sec" onClick={() => toggle(d)}>{d.active ? 'Deactivate' : 'Activate'}</button></span> }]} />
      </div>
      {modal && <DoctorForm initial={modal.id ? modal : null} onClose={() => setModal(null)} onDone={() => { setModal(null); r.reload(); }} />}
    </>
  );
}

export function AdminServices() {
  const r = useLoad(() => api.get('/admin/services'), []);
  const [modal, setModal] = useState(null);
  const [err, setErr] = useState('');
  const save = async () => {
    try { modal.id ? await api.put(`/admin/services/${modal.id}`, modal) : await api.post('/admin/services', modal); setModal(null); r.reload(); } catch (e) { setErr(e.message); }
  };
  const toggle = async (s) => { try { await api.put(`/admin/services/${s.id}`, { active: !s.active }); r.reload(); } catch (e) { setErr(e.message); } };
  return (
    <>
      <PageHead title="Charges & Services" sub="Ready-made charges reception can add to a bill."><button className="btn" onClick={() => { setErr(''); setModal({ name: '', category: 'other', default_price: '' }); }}><Plus size={16} /> Add Service</button></PageHead>
      <Alert>{(!modal && err) || r.error}</Alert>
      <div className="card">
        <Table rows={r.data || []} empty="No services yet."
          cols={[{ h: 'Service', r: (s) => <b>{s.name}</b> }, { h: 'Type', r: (s) => (s.category === 'doctor_fee' ? 'Doctor fee' : 'Other') }, { h: 'Default price', num: true, r: (s) => money(s.default_price) },
            { h: 'Status', r: (s) => <Badge label={s.active ? 'Active' : 'Hidden'} tone={s.active ? 'green' : 'gray'} /> },
            { h: '', r: (s) => <span className="gap"><button className="btn sm sec" onClick={() => { setErr(''); setModal(s); }}>Edit</button><button className="btn sm sec" onClick={() => toggle(s)}>{s.active ? 'Hide' : 'Show'}</button></span> }]} />
      </div>
      {modal && (
        <Modal title={modal.id ? 'Edit Service' : 'Add Service'} onClose={() => setModal(null)} actions={<><button className="btn sec" onClick={() => setModal(null)}>Cancel</button><button className="btn" onClick={save}>Save</button></>}>
          <Alert>{err}</Alert>
          <Field label="Service name" required><input value={modal.name} onChange={(e) => setModal({ ...modal, name: e.target.value })} /></Field>
          <div className="row">
            <Field label="Default price (₹)"><input type="number" min="0" value={modal.default_price} onChange={(e) => setModal({ ...modal, default_price: e.target.value })} /></Field>
            <Field label="Type"><select value={modal.category} onChange={(e) => setModal({ ...modal, category: e.target.value })}><option value="other">Other service</option><option value="doctor_fee">Doctor fee</option></select></Field>
          </div>
        </Modal>
      )}
    </>
  );
}

export function AdminSettings() {
  const { settings, setSettings } = useAuth();
  const [f, setF] = useState({ ...settings });
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setMsg({});
    try { setSettings(await api.put('/admin/settings', f)); setMsg({ kind: 'ok', text: 'Settings saved. They apply to new visits and documents immediately.' }); } catch (x) { setMsg({ kind: 'err', text: x.message }); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHead title="Hospital Settings" sub="Shown on every receipt, token and invoice." />
      <form className="card" style={{ maxWidth: 760 }} onSubmit={save}>
        {msg.text && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <Field label="Hospital name" required><input value={f.hospital_name || ''} onChange={set('hospital_name')} /></Field>
        <Field label="Address"><textarea value={f.hospital_address || ''} onChange={set('hospital_address')} /></Field>
        <div className="row"><Field label="Phone"><input value={f.hospital_phone || ''} onChange={set('hospital_phone')} /></Field><Field label="Email"><input type="email" value={f.hospital_email || ''} onChange={set('hospital_email')} /></Field></div>
        <h2 className="mb mt">Consultation charges</h2>
        <div className="row">
          <Field label="New case fee (₹)"><input type="number" min="0" value={f.consultation_fee_new ?? ''} onChange={set('consultation_fee_new')} /></Field>
          <Field label="Old case fee (₹)"><input type="number" min="0" value={f.consultation_fee_old ?? ''} onChange={set('consultation_fee_old')} /></Field>
          <Field label="Emergency case fee (₹)"><input type="number" min="0" value={f.consultation_fee_emergency ?? ''} onChange={set('consultation_fee_emergency')} /></Field>
        </div>
        <button className="btn lg" disabled={busy}>{busy ? 'Saving…' : 'Save Settings'}</button>
      </form>
    </>
  );
}

export function AdminAudit() {
  const [q, setQ] = useState('');
  const d = useDebounced(q.trim(), 300);
  const [skip, setSkip] = useState(0);
  const r = useLoad(() => api.get(`/admin/audit?q=${encodeURIComponent(d)}&skip=${skip}&limit=50`), [d, skip]);
  return (
    <>
      <PageHead title="Audit Log" sub="A permanent, read-only record of who did what." />
      <div className="card">
        <Field label="Search"><input value={q} onChange={(e) => { setQ(e.target.value); setSkip(0); }} placeholder="User, action or record (e.g. P-000125)" /></Field>
        <Alert>{r.error}</Alert>
        {r.loading && !r.data ? <Loading /> : (
          <>
            <Table rows={r.data?.rows || []} empty="No matching entries."
              cols={[{ h: 'Date & time', r: (a) => fmtDateTime(a.created_at) }, { h: 'User', r: (a) => `${a.user_name} (${a.role})` }, { h: 'Action', r: (a) => a.action }, { h: 'Record', r: (a) => a.record || '–' }]} />
            <div className="spread mt">
              <span className="muted small">{r.data?.total ?? 0} entries</span>
              <span className="gap"><button className="btn sec sm" disabled={skip === 0} onClick={() => setSkip(Math.max(0, skip - 50))}>Newer</button><button className="btn sec sm" disabled={!r.data || skip + 50 >= r.data.total} onClick={() => setSkip(skip + 50)}>Older</button></span>
            </div>
          </>
        )}
      </div>
    </>
  );
}
