import { useState } from 'react';
import { api } from '../services/api';
import useLoad from '../hooks/useLoad';
import { money, fmtDate, fmtDateTime, isoToday } from '../utils/format';
import { Alert, Loading, PageHead, Stat, Table } from '../components/ui';

const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };

// Admin: every daily cash closing, with shortages/excess highlighted.
export default function CashClosings() {
  const [from, setFrom] = useState(ago(29));
  const [to, setTo] = useState(isoToday());
  const r = useLoad(() => api.get(`/admin/cash-closings?from=${from}&to=${to}`), [from, to]);
  const d = r.data;
  const s = d?.summary;
  const tone = (n) => (n < 0 ? { color: 'var(--red)', fontWeight: 700 } : n > 0 ? { color: 'var(--yellow)', fontWeight: 700 } : { color: 'var(--green)' });

  return (
    <>
      <PageHead title="Daily Cash Closing" sub="Cash counted by reception at the end of each day, compared with the receipts they issued.">
        <span className="gap">
          <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} style={{ width: 160, margin: 0 }} aria-label="From" />
          <span>to</span>
          <input type="date" value={to} min={from} max={isoToday()} onChange={(e) => e.target.value && setTo(e.target.value)} style={{ width: 160, margin: 0 }} aria-label="To" />
        </span>
      </PageHead>
      <Alert>{r.error}</Alert>
      {r.loading && !d ? <Loading /> : d && (
        <>
          <div className="stats">
            <Stat label="Closings" value={s.closings} />
            <Stat label="Expected cash" value={money(s.expected_cash)} />
            <Stat label="Counted cash" value={money(s.counted_cash)} />
            <Stat label="Net difference" value={money(s.net_difference)} tone={s.net_difference === 0 ? 'good' : 'warn'} />
            <Stat label="Shortage" value={money(-s.shortage)} tone={s.shortage < 0 ? 'warn' : ''} />
            <Stat label="Days not matching" value={s.mismatched} tone={s.mismatched ? 'warn' : 'good'} />
          </div>

          {d.unclosed.length > 0 && (
            <div className="card">
              <h2>Days with payments but no cash closing</h2>
              <Table
                rows={d.unclosed}
                cols={[
                  { h: 'Date', r: (u) => fmtDate(u.date) },
                  { h: 'Cashier', r: (u) => u.cashier },
                  { h: 'Receipts', num: true, r: (u) => u.count },
                  { h: 'Collected', num: true, r: (u) => money(u.total) },
                ]}
              />
            </div>
          )}

          <div className="card">
            <h2>Closings</h2>
            <Table
              rows={d.closings} empty="No cash closings in this period."
              cols={[
                { h: 'Date', r: (c) => <b>{fmtDate(c.date)}</b> },
                { h: 'Cashier', r: (c) => c.cashier },
                { h: 'Expected cash', num: true, r: (c) => money(c.expected.cash) },
                { h: 'Counted cash', num: true, r: (c) => money(c.counted_cash) },
                { h: 'Difference', num: true, r: (c) => <span style={tone(c.difference)}>{c.difference === 0 ? 'Matched' : `${c.difference > 0 ? '+' : ''}${money(c.difference)}`}</span> },
                { h: 'UPI', num: true, r: (c) => money(c.expected.upi) },
                { h: 'Card', num: true, r: (c) => money(c.expected.card) },
                { h: 'Closed at', r: (c) => fmtDateTime(c.closed_at) },
                { h: 'Note', r: (c) => c.note || '–' },
              ]}
            />
          </div>
        </>
      )}
    </>
  );
}
