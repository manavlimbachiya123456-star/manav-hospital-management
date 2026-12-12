import { useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, Smartphone } from 'lucide-react';
import { api } from '../services/api';
import useLoad from '../hooks/useLoad';
import { money, fmtDate, fmtDateTime } from '../utils/format';
import { Alert, Field, Loading, PageHead, Stat } from '../components/ui';

const diffText = (d) => (d === 0 ? 'Matched' : d < 0 ? `Short by ${money(-d)}` : `Extra ${money(d)}`);
const diffTone = (d) => (d === 0 ? 'good' : 'warn');

// Reception: close the day. Expected totals come from the receipts this user issued today.
export default function CashClosing() {
  const t = useLoad(() => api.get('/cash-closing/today'), []);
  const [counted, setCounted] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const d = done || t.data;

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    if (counted === '' || Number(counted) < 0) { setErr('Please enter the cash you counted.'); return; }
    setBusy(true);
    try { setDone(await api.post('/cash-closing', { counted_cash: Number(counted), note })); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };

  if (t.loading && !d) return <Loading />;
  if (!d) return <Alert>{t.error}</Alert>;
  const c = d.closing;
  const diff = counted === '' ? null : Math.round((Number(counted) - d.expected.cash) * 100) / 100;

  return (
    <>
      <PageHead title="Daily Cash Closing" sub={`${fmtDate(d.date)} · totals of the receipts you issued today. Count the cash in your drawer and enter it below.`} />
      <div className="stats">
        <Stat label="Cash to hand over" value={money(c ? c.expected.cash : d.expected.cash)} tone="good" />
        <Stat label="UPI received" value={money(c ? c.expected.upi : d.expected.upi)} />
        <Stat label="Card received" value={money(c ? c.expected.card : d.expected.card)} />
        <Stat label="Total collected" value={money(c ? c.expected.total : d.expected.total)} />
        <Stat label="Receipts" value={c ? c.expected.count : d.expected.count} />
      </div>

      {c ? (
        <div className="card" style={{ maxWidth: 640 }}>
          <Alert kind="ok">Today's cash is closed ({fmtDateTime(c.closed_at)}). It cannot be changed; the admin can see it.</Alert>
          <dl className="kv">
            <dt>Expected cash</dt><dd>{money(c.expected.cash)}</dd>
            <dt>Counted cash</dt><dd>{money(c.counted_cash)}</dd>
            <dt>Result</dt><dd><b style={{ color: c.difference === 0 ? 'var(--green)' : 'var(--red)' }}>{diffText(c.difference)}</b></dd>
            {c.note && (<><dt>Note</dt><dd>{c.note}</dd></>)}
          </dl>
          {d.late_payments && <Alert kind="warn">You received {money(d.late_payments.total)} in {d.late_payments.count} payment(s) after closing. Tell the admin; these are not in today's closing.</Alert>}
        </div>
      ) : (
        <form className="card" style={{ maxWidth: 640 }} onSubmit={submit} noValidate>
          <h2><Banknote size={18} style={{ verticalAlign: -3 }} /> Count your cash</h2>
          <div className="muted small mb"><Smartphone size={14} style={{ verticalAlign: -2 }} /> UPI and <CreditCard size={14} style={{ verticalAlign: -2 }} /> card money is checked in the bank; only count the notes and coins.</div>
          <Alert>{err}</Alert>
          <div className="alert info">Expected cash in drawer: <b>{money(d.expected.cash)}</b></div>
          <Field label="Cash counted (₹)" required>
            <input type="number" inputMode="decimal" min="0" step="0.01" value={counted} onChange={(e) => setCounted(e.target.value)} autoFocus />
          </Field>
          {diff !== null && (
            <div className={`alert ${diff === 0 ? 'ok' : 'warn'}`}>
              {diff === 0 ? 'Cash matches.' : `${diffText(diff)}. Please write a reason below.`}
            </div>
          )}
          <Field label={`Note${diff ? ' (required when cash does not match)' : ' (optional)'}`}>
            <textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Rs 50 given as change, will be adjusted tomorrow" />
          </Field>
          <button className="btn lg" disabled={busy}><CheckCircle2 size={18} /> {busy ? 'Closing…' : 'Close the day'}</button>
          <div className="muted small mt">You can close only once per day, and it cannot be edited afterwards.</div>
        </form>
      )}
    </>
  );
}
