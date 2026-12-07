import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { STATUS } from '../utils/format';

export const Logo = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" fill="currentColor" /></svg>
);

export function Badge({ status, label, tone }) {
  const [text, t] = STATUS[status] || [label || status, tone || 'gray'];
  return <span className={`badge ${tone || t}`}>{label || text}</span>;
}

export const CaseTag = ({ r }) => (
  <>{{ NEW: 'New', OLD: 'Old' }[r.case_type]}{r.is_emergency && <> <span className="badge red">EMERGENCY</span></>}</>
);

export const Spinner = () => <span className="spinner" role="status" aria-label="Loading" />;
export const Loading = ({ text = 'Loading…' }) => <div className="loading"><Spinner /> <span style={{ marginLeft: 8 }}>{text}</span></div>;
export const Alert = ({ kind = 'err', children }) => (children ? <div className={`alert ${kind}`} role={kind === 'err' ? 'alert' : 'status'}>{children}</div> : null);

export function PageHead({ title, sub, children }) {
  return (
    <div className="pagehead">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      <div className="gap">{children}</div>
    </div>
  );
}

export const Stat = ({ label, value, tone = '' }) => (
  <div className={`stat ${tone}`}><div className="l">{label}</div><div className="v">{value}</div></div>
);

export function Field({ label, error, required, children }) {
  return (
    <label className="f">
      {label}{required && <span className="req"> *</span>}
      {children}
      {error && <div className="err">{error}</div>}
    </label>
  );
}

export function Page({ state, children, empty }) {
  if (state.loading && !state.data) return <Loading />;
  if (state.error && !state.data) return <Alert>{state.error}</Alert>;
  if (empty && Array.isArray(state.data) && !state.data.length) return <div className="empty">{empty}</div>;
  return children(state.data);
}

export function Modal({ title, onClose, children, actions }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
        <div className="actions">{actions}</div>
      </div>
    </div>
  );
}

// Asks for confirmation before anything destructive or irreversible.
export function Confirm({ title, text, confirmLabel = 'Confirm', danger, onYes, onClose, busy }) {
  return (
    <Modal title={title} onClose={onClose} actions={(
      <>
        <button className="btn sec" onClick={onClose} disabled={busy}>Cancel</button>
        <button className={`btn ${danger ? 'danger' : ''}`} onClick={onYes} disabled={busy}>{busy ? 'Please wait…' : confirmLabel}</button>
      </>
    )}>
      <p style={{ margin: 0 }}>{text}</p>
    </Modal>
  );
}

export const PatientLink = ({ p }) => (p ? <Link to={`/patients/${p.id}`}><b>{p.full_name}</b></Link> : '–');
export const Pid = ({ children }) => <span className="pid">{children}</span>;

export const AddIcon = () => <Plus size={16} />;

// Small debounce for search boxes.
export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

export function Table({ cols, rows, empty = 'Nothing to show yet.', foot }) {
  return (
    <div className="tablewrap">
      <table>
        <thead><tr>{cols.map((c) => <th key={c.h} className={c.num ? 'num' : ''}>{c.h}</th>)}</tr></thead>
        <tbody>
          {rows.length ? rows.map((r, i) => (
            <tr key={r.id || r._id || i}>{cols.map((c) => <td key={c.h} className={c.num ? 'num' : ''}>{c.r(r)}</td>)}</tr>
          )) : <tr><td colSpan={cols.length} className="empty">{empty}</td></tr>}
          {foot}
        </tbody>
      </table>
    </div>
  );
}
