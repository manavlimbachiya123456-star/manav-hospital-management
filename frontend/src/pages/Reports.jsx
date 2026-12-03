import { useState } from 'react';
import { api, openFile } from '../services/api';
import useLoad from '../hooks/useLoad';
import { useAuth } from '../hooks/useAuth';
import { money, fmtTime, isoToday } from '../utils/format';
import { Alert, Field, Loading, PageHead, Stat, Table } from '../components/ui';

export function Reports() {
  const [date, setDate] = useState(isoToday());
  const r = useLoad(() => api.get(`/reports/daily?date=${date}`), [date]);
  const d = r.data;
  const [err, setErr] = useState('');
  return (
    <>
      <PageHead title="Daily Report" sub="Collections and activity for the selected day">
        <label className="f" style={{ margin: 0 }}>Date<input type="date" max={isoToday()} value={date} onChange={(e) => setDate(e.target.value || isoToday())} style={{ width: 180 }} /></label>
        <button className="btn sec" onClick={() => window.print()}>Print</button>
      </PageHead>
      <Alert>{err || r.error}</Alert>
      {r.loading && !d ? <Loading /> : d && (
        <>
          <div className="stats">
            <Stat label="Patients" value={d.patients} /><Stat label="Admissions" value={d.admissions} tone="info" /><Stat label="Discharges" value={d.discharges} tone="good" />
            <Stat label="Total Collected" value={money(d.total)} tone="good" />
            <Stat label="Cash" value={money(d.by_method.Cash)} /><Stat label="UPI" value={money(d.by_method.UPI)} /><Stat label="Card" value={money(d.by_method.Card)} />
          </div>
          <div className="card">
            <h2>Payments</h2>
            <Table
              rows={d.payments} empty="No payments on this date."
              cols={[
                { h: 'Receipt', r: (p) => <b>{p.receipt_no}</b> }, { h: 'Time', r: (p) => fmtTime(p.time) }, { h: 'Patient', r: (p) => `${p.patient_name} (${p.patient_code})` },
                { h: 'Type', r: (p) => (p.kind === 'FINAL' ? 'Final bill' : 'Consultation') }, { h: 'Method', r: (p) => p.method }, { h: 'Received by', r: (p) => p.received_by || '–' },
                { h: 'Amount', num: true, r: (p) => money(p.amount) },
                { h: '', r: (p) => <button className="btn sm sec noprint" onClick={() => openFile(`/billing/receipt/${p.id}.pdf`).catch((e) => setErr(e.message))}>Receipt</button> },
              ]}
            />
          </div>
        </>
      )}
    </>
  );
}

export function SettingsPage() {
  const { user, settings } = useAuth();
  const [f, setF] = useState({ current_password: '', new_password: '', confirm: '' });
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (f.new_password !== f.confirm) { setMsg({ kind: 'err', text: 'The new passwords do not match.' }); return; }
    setBusy(true); setMsg({});
    try {
      await api.put('/auth/password', { current_password: f.current_password, new_password: f.new_password });
      setF({ current_password: '', new_password: '', confirm: '' }); setMsg({ kind: 'ok', text: 'Password changed.' });
    } catch (x) { setMsg({ kind: 'err', text: x.message }); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHead title="Settings" sub={`Signed in as ${user.name}`} />
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h2>Hospital information</h2>
          <dl className="kv">
            <dt>Name</dt><dd>{settings.hospital_name}</dd><dt>Address</dt><dd>{settings.hospital_address}</dd>
            <dt>Phone</dt><dd>{settings.hospital_phone}</dd><dt>Email</dt><dd>{settings.hospital_email}</dd>
          </dl>
          <p className="muted small mt">Only the hospital administrator can change these details and the consultation charges.</p>
        </div>
        <form className="card" onSubmit={submit}>
          <h2>Change password</h2>
          {msg.text && <Alert kind={msg.kind}>{msg.text}</Alert>}
          <Field label="Current password"><input type="password" autoComplete="current-password" value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} required /></Field>
          <Field label="New password (min 8 characters)"><input type="password" autoComplete="new-password" minLength={8} value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} required /></Field>
          <Field label="Confirm new password"><input type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} required /></Field>
          <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Change Password'}</button>
        </form>
      </div>
    </>
  );
}
