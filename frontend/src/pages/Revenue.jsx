import { useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Printer } from 'lucide-react';
import { api, downloadFile } from '../services/api';
import useLoad from '../hooks/useLoad';
import { money, fmtDate } from '../utils/format';
import { Alert, Loading, PageHead, Stat, Table } from '../components/ui';
import { BarChart } from '../components/Charts';

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const shift = (m, by) => { const [y, mm] = m.split('-').map(Number); const d = new Date(y, mm - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const compact = (v) => (v >= 100000 ? `${Math.round(v / 10000) / 10}L` : v >= 1000 ? `${Math.round(v / 100) / 10}k` : v);
const pct = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–');

export default function Revenue() {
  const [month, setMonth] = useState(thisMonth());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const m = useLoad(() => api.get(`/admin/revenue/monthly?month=${month}`), [month]);
  const t = useLoad(() => api.get('/admin/revenue/trend?months=12'), []);
  const d = m.data;
  const cur = thisMonth();

  const exportCsv = async () => {
    setBusy(true); setErr('');
    try { await downloadFile(`/admin/revenue/export.csv?month=${month}`, `manav-hospital-revenue-${month}.csv`); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const change = d?.previous.change_pct;

  const cats = d && [['Consultation fees', d.by_category.consultation], ['Doctor fees', d.by_category.doctor_fee], ['Room charges', d.by_category.room], ['Other services', d.by_category.other]];

  return (
    <>
      <PageHead title="Monthly Revenue" sub="Money actually collected, from every receipt issued in the month.">
        <span className="gap noprint">
          <button className="btn sec sm" aria-label="Previous month" onClick={() => setMonth(shift(month, -1))}><ChevronLeft size={16} /></button>
          <input type="month" value={month} max={cur} min="2000-01" onChange={(e) => e.target.value && setMonth(e.target.value)} style={{ width: 170, margin: 0 }} aria-label="Month" />
          <button className="btn sec sm" aria-label="Next month" disabled={month >= cur} onClick={() => setMonth(shift(month, 1))}><ChevronRight size={16} /></button>
          <button className="btn" onClick={exportCsv} disabled={busy}><Download size={16} /> {busy ? 'Preparing…' : 'Export CSV'}</button>
          <button className="btn sec" onClick={() => window.print()}><Printer size={16} /> Print</button>
        </span>
      </PageHead>
      <Alert>{err || m.error}</Alert>
      {m.loading && !d ? <Loading /> : d && (
        <>
          <h2 className="mb">{d.label}</h2>
          <div className="stats">
            <Stat label="Total income" value={money(d.collected)} tone="good" />
            <Stat label={`vs ${d.previous.label}`} value={change == null ? '–' : `${change > 0 ? '+' : ''}${change}%`} tone={change != null && change < 0 ? 'warn' : 'info'} />
            <Stat label="Average per working day" value={money(d.avg_per_active_day)} />
            <Stat label="Best day" value={d.best_day ? `${money(d.best_day.value)}` : '–'} />
            <Stat label="Patients seen" value={d.patients.total} />
            <Stat label="Income per visit" value={money(d.patients.avg_income_per_visit)} />
            <Stat label="Pending bills (today)" value={money(d.pending_now)} tone="warn" />
          </div>
          {d.best_day && <div className="muted small mb">Best day: {fmtDate(d.best_day.date)} · {d.previous.label} total was {money(d.previous.collected)}.</div>}

          <div className="grid g2" style={{ alignItems: 'start' }}>
            <div className="card">
              <h2>Income by source</h2>
              <Table
                rows={cats.map(([label, v]) => ({ id: label, label, v }))}
                cols={[{ h: 'Source', r: (r) => r.label }, { h: 'Amount', num: true, r: (r) => money(r.v) }, { h: 'Share', num: true, r: (r) => pct(r.v, d.by_category.total) }]}
                foot={<tr className="total"><td>Total</td><td className="num">{money(d.by_category.total)}</td><td className="num">100%</td></tr>}
              />
            </div>
            <div className="card">
              <h2>Payment methods</h2>
              <Table
                rows={['Cash', 'UPI', 'Card'].map((k) => ({ id: k, k, v: d.by_method[k] }))}
                cols={[{ h: 'Method', r: (r) => r.k }, { h: 'Amount', num: true, r: (r) => money(r.v) }, { h: 'Share', num: true, r: (r) => pct(r.v, d.collected) }]}
                foot={<tr className="total"><td>Total collected</td><td className="num">{money(d.collected)}</td><td className="num">100%</td></tr>}
              />
              <div className="muted small mt">Admissions {d.patients.admissions} · Discharges {d.patients.discharges} · New cases {d.patients.new_cases} · Old cases {d.patients.old_cases} · Emergency cases {d.patients.emergency_cases ?? 0}</div>
            </div>
          </div>

          <div className="card mt">
            <h2>Daily income – {d.label}</h2>
            <BarChart data={d.daily} format={compact} />
          </div>

          <div className="card mt">
            <h2>Income by doctor</h2>
            <Table
              rows={d.doctors} empty="No paid items for any doctor this month."
              cols={[{ h: 'Doctor', r: (x) => <b>{x.name}</b> }, { h: 'Visits billed', num: true, r: (x) => x.visits }, { h: 'Income', num: true, r: (x) => money(x.revenue) }, { h: 'Share', num: true, r: (x) => pct(x.revenue, d.by_category.total) }]}
            />
            <div className="muted small mt">Includes consultation, doctor fees, room and other charges billed on that doctor's visits.</div>
          </div>
        </>
      )}

      <div className="card mt">
        <h2>Last 12 months</h2>
        {t.loading && !t.data ? <Loading /> : t.data && (
          <>
            <BarChart data={t.data.months.map((x) => ({ label: x.label.slice(0, 3), value: x.total }))} format={compact} />
            <div className="muted small mt mb">12-month total {money(t.data.total)} · monthly average {money(t.data.average)}{t.data.best_month ? ` · best month ${t.data.best_month.label} (${money(t.data.best_month.total)})` : ''}. Click a month to open it.</div>
            <div className="tablewrap">
              <table>
                <thead><tr><th>Month</th><th className="num">Consultation</th><th className="num">Doctor fees</th><th className="num">Room</th><th className="num">Other</th><th className="num">Total</th><th className="num">Patients</th></tr></thead>
                <tbody>
                  {[...t.data.months].reverse().map((x) => (
                    <tr key={x.month} onClick={() => { setMonth(x.month); window.scrollTo({ top: 0, behavior: 'smooth' }); }} style={{ cursor: 'pointer', background: x.month === month ? 'var(--sky)' : undefined }}>
                      <td><b>{x.label}</b></td><td className="num">{money(x.consultation)}</td><td className="num">{money(x.doctor_fee)}</td><td className="num">{money(x.room)}</td><td className="num">{money(x.other)}</td>
                      <td className="num"><b>{money(x.total)}</b></td><td className="num">{x.patients}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </>
  );
}
