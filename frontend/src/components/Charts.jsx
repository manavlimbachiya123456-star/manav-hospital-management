const PALETTE = ['#1f6fd1', '#2e9e6a', '#e5a50a', '#b3261e'];

// Simple bar chart for daily series [{label|date, value}].
export function BarChart({ data, format = (v) => v }) {
  const rows = (data || []).map((d) => ({ label: d.label || (d.date ? d.date.slice(5) : ''), value: Number(d.value || 0) }));
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="bars" role="img" aria-label="Bar chart">
      {rows.map((r, i) => (
        <div className="b" key={i} title={`${r.label}: ${format(r.value)}`}>
          <em>{r.value ? format(r.value) : ''}</em>
          <i style={{ height: `${(r.value / max) * 100}%` }} />
          <span>{r.label}</span>
        </div>
      ))}
    </div>
  );
}

// Donut chart for [{name, value}].
export function Donut({ data }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const R = 54; const C = 2 * Math.PI * R;
  let off = 0;
  return (
    <div className="gap" style={{ alignItems: 'center' }}>
      <svg width="140" height="140" viewBox="0 0 140 140" role="img" aria-label="Donut chart">
        <circle cx="70" cy="70" r={R} fill="none" stroke="#eef2f7" strokeWidth="22" />
        {total > 0 && data.map((d, i) => {
          const len = (d.value / total) * C;
          const el = <circle key={d.name} cx="70" cy="70" r={R} fill="none" stroke={PALETTE[i % PALETTE.length]} strokeWidth="22"
            strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 70 70)" />;
          off += len;
          return el;
        })}
        <text x="70" y="76" textAnchor="middle" fontSize="22" fontWeight="700" fill="#0b2a5b">{total}</text>
      </svg>
      <div className="legend" style={{ flexDirection: 'column', gap: 6 }}>
        {data.map((d, i) => <div key={d.name}><i style={{ background: PALETTE[i % PALETTE.length] }} />{d.name}: <b>{d.value}</b></div>)}
      </div>
    </div>
  );
}
