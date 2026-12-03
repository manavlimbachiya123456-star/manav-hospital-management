import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FileText, Printer, Trash2 } from 'lucide-react';
import { api, openFile } from '../services/api';
import useLoad from '../hooks/useLoad';
import { useAuth } from '../hooks/useAuth';
import { money, fmtDate, fmtDateTime, isoToday } from '../utils/format';
import { Alert, Badge, Field, Loading, Modal, PageHead, PatientLink, Pid, Table } from '../components/ui';

export function BillList({ kind }) {
  const final = kind === 'final';
  const r = useLoad(() => api.get(`/billing/${kind}`), [kind], 30000);
  const [err, setErr] = useState('');
  return (
    <>
      <PageHead title={final ? 'Final Bills' : 'Pending Bills'} sub={final ? 'Most recent 100 closed bills' : 'Completed or admitted patients with an outstanding balance'} />
      <Alert>{err || r.error}</Alert>
      <div className="card">
        {r.loading && !r.data ? <Loading /> : (
          <Table
            rows={r.data || []} empty={final ? 'No final bills yet.' : 'No pending bills. All caught up.'}
            cols={[
              { h: 'Invoice', r: (x) => <b>{x.invoice_no}</b> }, { h: 'Patient ID', r: (x) => <Pid>{x.patient.patient_code}</Pid> }, { h: 'Patient', r: (x) => <PatientLink p={x.patient} /> },
              ...(final ? [{ h: 'Closed', r: (x) => fmtDate(x.finalized_at) }] : [{ h: 'Status', r: (x) => <Badge status={x.status} /> }]),
              { h: 'Total', num: true, r: (x) => money(x.total) }, { h: 'Paid', num: true, r: (x) => money(x.paid) },
              ...(final ? [] : [{ h: 'Outstanding', num: true, r: (x) => <b style={{ color: 'var(--red)' }}>{money(x.outstanding)}</b> }]),
              { h: '', r: (x) => (final
                ? <button className="btn sm sec" onClick={() => openFile(`/billing/invoice/${x.encounter_id}.pdf`).catch((e) => setErr(e.message))}><Printer size={14} /> Invoice</button>
                : <Link className="btn sm" to={`/billing/${x.encounter_id}`}>Open Bill</Link>) },
            ]}
          />
        )}
      </div>
    </>
  );
}

export function PaymentsList() {
  const [date, setDate] = useState(isoToday());
  const r = useLoad(() => api.get(`/billing/payments?date=${date}`), [date]);
  const [err, setErr] = useState('');
  const total = (r.data || []).reduce((s, p) => s + p.amount, 0);
  return (
    <>
      <PageHead title="Payments" sub="Every payment is recorded as a separate transaction.">
        <label className="f" style={{ margin: 0 }}>Date<input type="date" max={isoToday()} value={date} onChange={(e) => setDate(e.target.value || isoToday())} style={{ width: 180 }} /></label>
      </PageHead>
      <Alert>{err || r.error}</Alert>
      <div className="card">
        {r.loading && !r.data ? <Loading /> : (
          <Table
            rows={r.data || []} empty="No payments on this date."
            cols={[
              { h: 'Receipt', r: (p) => <b>{p.receipt_no}</b> }, { h: 'Time', r: (p) => fmtDateTime(p.created_at) }, { h: 'Patient', r: (p) => <PatientLink p={p.patient} /> },
              { h: 'Type', r: (p) => (p.kind === 'FINAL' ? 'Final bill' : 'Consultation') }, { h: 'Method', r: (p) => p.method },
              { h: 'Received by', r: (p) => p.received_by || '–' }, { h: 'Amount', num: true, r: (p) => money(p.amount) },
              { h: '', r: (p) => <button className="btn sm sec" onClick={() => openFile(`/billing/receipt/${p.id}.pdf`).catch((e) => setErr(e.message))}>Receipt</button> },
            ]}
            foot={(r.data || []).length > 0 && <tr className="total"><td colSpan={6}>Total collected</td><td className="num">{money(total)}</td><td /></tr>}
          />
        )}
      </div>
    </>
  );
}

function FinalizeModal({ bill, admitted, onClose, onDone }) {
  const [method, setMethod] = useState('');
  const [ref, setRef] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const due = bill.outstanding;
  const go = async () => {
    if (due > 0 && !method) { setErr('Please choose a payment method.'); return; }
    setBusy(true); setErr('');
    try { onDone(await api.post(`/billing/encounters/${bill.invoice.encounter}/finalize`, { method, reference: ref })); } catch (e) { setErr(e.message); setBusy(false); }
  };
  return (
    <Modal title={admitted ? 'Discharge & Final Bill' : 'Generate Final Bill'} onClose={onClose}
      actions={<><button className="btn sec" onClick={onClose} disabled={busy}>Back</button><button className="btn ok lg" onClick={go} disabled={busy}>{busy ? 'Processing…' : due > 0 ? `Collect ${money(due)} & Generate Invoice` : 'Generate Invoice'}</button></>}>
      <Alert>{err}</Alert>
      <table style={{ marginBottom: 14 }}><tbody>
        <tr><td>Total Charges</td><td className="num">{money(bill.total)}</td></tr>
        <tr><td>− Already Paid</td><td className="num">{money(bill.paid)}</td></tr>
        <tr className="total"><td>= Outstanding Amount</td><td className="num">{money(due)}</td></tr>
      </tbody></table>
      {due > 0 && (
        <>
          <div className="bold" style={{ color: 'var(--navy)' }}>Payment Method (full payment)</div>
          <div className="radio mb">
            {['Cash', 'UPI', 'Card'].map((m) => <label key={m} className={method === m ? 'on' : ''}><input type="radio" name="fm" checked={method === m} onChange={() => setMethod(m)} />{m}</label>)}
          </div>
          {method && method !== 'Cash' && <Field label="Transaction reference (optional)"><input value={ref} maxLength={40} onChange={(e) => setRef(e.target.value)} /></Field>}
        </>
      )}
      {admitted && <div className="alert info">The patient will be discharged and the room will be marked Available.</div>}
    </Modal>
  );
}

export function BillDetail() {
  const { encId } = useParams();
  const { user } = useAuth();
  const isRec = user.role === 'reception';
  const b = useLoad(async () => {
    const visit = await api.get(`/billing/encounters/${encId}`);
    const bill = isRec && visit.status !== 'CLOSED' ? await api.get(`/billing/encounters/${encId}/preview`) : visit.bill;
    return { visit, bill };
  }, [encId]);
  const services = useLoad(() => (isRec ? api.get('/billing/services') : Promise.resolve([])), []);
  const [add, setAdd] = useState({ service: '', description: '', amount: '', category: 'other' });
  const [err, setErr] = useState('');
  const [fin, setFin] = useState(false);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  if (b.loading && !b.data) return <Loading />;
  if (!b.data) return <Alert>{b.error}</Alert>;
  const { visit } = b.data;
  const bill = done?.bill || b.data.bill;
  const p = visit.patient;
  const closed = visit.status === 'CLOSED' || bill.invoice.status === 'FINAL';
  const admitted = visit.status === 'ADMITTED';
  const open = (path) => openFile(path).catch((e) => setErr(e.message));

  const pickService = (id) => {
    const s = (services.data || []).find((x) => x.id === id);
    setAdd(s ? { service: id, description: s.name, amount: s.default_price, category: s.category } : { ...add, service: '' });
  };
  const addCharge = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await api.post(`/billing/encounters/${encId}/charges`, { description: add.description, amount: add.amount, category: add.category }); setAdd({ service: '', description: '', amount: '', category: 'other' }); b.reload(); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const remove = async (item) => {
    try { await api.del(`/billing/items/${item.id}`); b.reload(); } catch (x) { setErr(x.message); }
  };

  return (
    <>
      <PageHead title="Patient Bill" sub={<><Pid>{p.patient_code}</Pid> <b>{p.full_name}</b> · Invoice {bill.invoice.invoice_no}</>}>
        <Badge status={closed ? 'CLOSED' : visit.status} />
        {closed && <button className="btn" onClick={() => open(`/billing/invoice/${encId}.pdf`)}><FileText size={16} /> Final Invoice PDF</button>}
        {closed && (done?.admission || b.data.visit.admission) && <button className="btn sec" onClick={() => open(`/billing/discharge/${(done?.admission || b.data.visit.admission).id}.pdf`)}>Discharge Summary</button>}
        {isRec && !closed && <button className="btn ok lg" onClick={() => setFin(true)}>{admitted ? 'Discharge & Final Bill' : 'Generate Final Bill'}</button>}
      </PageHead>
      {done && <Alert kind="ok">Payment recorded and the visit is closed. {done.payment ? <>Receipt <b>{done.payment.receipt_no}</b>. <button className="btn sm sec" onClick={() => open(`/billing/receipt/${done.payment.id}.pdf`)}><Printer size={14} /> Print receipt</button></> : 'Nothing was outstanding.'}</Alert>}
      <Alert>{err || b.error}</Alert>
      <div className="card">
        <Table
          rows={bill.items} empty="No charges yet."
          cols={[
            { h: 'Service', r: (i) => i.description }, { h: 'Amount', num: true, r: (i) => money(i.amount) }, { h: 'Status', r: (i) => <Badge status={i.status} /> },
            ...(isRec && !closed ? [{ h: '', r: (i) => (i.status === 'PENDING' && ['doctor_fee', 'other'].includes(i.category) ? <button className="btn danger sm" aria-label="Remove charge" onClick={() => remove(i)}><Trash2 size={14} /></button> : null) }] : []),
          ]}
          foot={<>
            <tr className="total"><td>TOTAL BILL</td><td className="num">{money(bill.total)}</td><td colSpan={2} /></tr>
            <tr><td>PAID</td><td className="num">{money(bill.paid)}</td><td colSpan={2} /></tr>
            <tr><td><b>OUTSTANDING</b></td><td className="num"><b style={{ color: bill.outstanding ? 'var(--red)' : 'var(--green)' }}>{money(bill.outstanding)}</b></td><td colSpan={2} /></tr>
          </>}
        />
      </div>
      {isRec && !closed && ['COMPLETED', 'ADMITTED'].includes(visit.status) && (
        <form className="card" onSubmit={addCharge}>
          <h2>Add charge</h2>
          <div className="row" style={{ gridTemplateColumns: '1.2fr 2fr 1fr 1fr auto', alignItems: 'end' }}>
            <Field label="Service"><select value={add.service} onChange={(e) => pickService(e.target.value)}><option value="">Custom…</option>{(services.data || []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            <Field label="Description"><input value={add.description} onChange={(e) => setAdd({ ...add, description: e.target.value })} required /></Field>
            <Field label="Amount (₹)"><input type="number" min="1" value={add.amount} onChange={(e) => setAdd({ ...add, amount: e.target.value })} required /></Field>
            <Field label="Type"><select value={add.category} onChange={(e) => setAdd({ ...add, category: e.target.value })}><option value="other">Other</option><option value="doctor_fee">Doctor fee</option></select></Field>
            <button className="btn" style={{ marginBottom: 14 }} disabled={busy}>Add</button>
          </div>
        </form>
      )}
      <div className="card">
        <h2>Payment transactions</h2>
        <Table
          rows={bill.payments} empty="No payments recorded yet."
          cols={[{ h: 'Receipt', r: (x) => <b>{x.receipt_no}</b> }, { h: 'Date', r: (x) => fmtDateTime(x.created_at) }, { h: 'Type', r: (x) => (x.kind === 'FINAL' ? 'Final bill' : 'Consultation') },
            { h: 'Method', r: (x) => x.method }, { h: 'Amount', num: true, r: (x) => money(x.amount) },
            { h: '', r: (x) => <button className="btn sm sec" onClick={() => open(`/billing/receipt/${x.id}.pdf`)}>Receipt</button> }]}
        />
      </div>
      {fin && <FinalizeModal bill={bill} admitted={admitted} onClose={() => setFin(false)} onDone={(r) => { setFin(false); setDone(r); b.reload(); }} />}
    </>
  );
}
