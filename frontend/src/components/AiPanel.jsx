import { useState } from 'react';
import { Sparkles, Send } from 'lucide-react';
import { api, openFile } from '../services/api';
import useLoad from '../hooks/useLoad';
import { fmtDate } from '../utils/format';
import { Alert, Loading } from './ui';

const LABEL = 'AI-generated summary – Doctor review required.';

function Sources({ sources, onError }) {
  if (!sources?.length) return null;
  const open = (s) => {
    if (s.doc_id?.startsWith('report-')) openFile(`/reports/${s.doc_id.slice(7)}/file`).catch((e) => onError(e.message));
  };
  return (
    <div className="mt"><span className="muted small bold">Sources: </span>
      {sources.map((s) => (
        <button key={s.doc_id} className="src" type="button" onClick={() => open(s)} title={s.doc_id.startsWith('report-') ? 'Open original report' : 'Consultation record'}>
          {s.title}
        </button>
      ))}
    </div>
  );
}

// Per-patient AI history summary + question box. The AI service only sees this patient's records.
export default function AiPanel({ patientId }) {
  const sum = useLoad(() => api.get(`/ai/summary/${patientId}`), [patientId]);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [answer, setAnswer] = useState(null);

  const generate = async () => {
    setBusy(true); setErr('');
    try { sum.setData(await api.post(`/ai/summary/${patientId}`)); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const ask = async (text) => {
    const question = (text ?? q).trim();
    if (question.length < 3) { setErr('Please type your question about this patient.'); return; }
    setQ(question); setAsking(true); setErr(''); setAnswer(null);
    try { setAnswer(await api.post(`/ai/ask/${patientId}`, { question })); } catch (e) { setErr(e.message); } finally { setAsking(false); }
  };
  const s = sum.data;
  const examples = ['Summarize this patient\'s previous history.', 'What medicines were prescribed during the last visit?', 'Compare the previous two reports.', 'What was the diagnosis during the previous visit?'];

  return (
    <div className="ai">
      <div className="spread">
        <h2 style={{ margin: 0 }}><Sparkles size={18} style={{ verticalAlign: -3 }} /> AI Patient History Summary</h2>
        <button className="btn sec sm" onClick={generate} disabled={busy}>{busy ? 'Working…' : s ? 'Refresh summary' : 'Generate summary'}</button>
      </div>
      <div className="mt"><span className="tag">{LABEL}</span></div>
      <Alert>{err}</Alert>
      {sum.loading && !s ? <Loading /> : s ? (
        <>
          <div className="body">{s.summary}</div>
          <Sources sources={s.sources} onError={setErr} />
          <div className="muted small mt">Generated {fmtDate(s.created_at)}</div>
        </>
      ) : <div className="muted">No summary yet. Click “Generate summary” to read this patient’s reports and past consultations.</div>}

      <hr style={{ border: 0, borderTop: '1px solid var(--sky-2)', margin: '18px 0' }} />
      <label className="f" style={{ marginBottom: 8 }}>Ask about this patient's history…
        <div className="gap" style={{ flexWrap: 'nowrap' }}>
          <input value={q} maxLength={400} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), ask())} placeholder="e.g. What was the diagnosis during the previous visit?" />
          <button type="button" className="btn" onClick={() => ask()} disabled={asking} style={{ marginTop: 5, whiteSpace: 'nowrap' }}><Send size={16} /> {asking ? 'Asking…' : 'Ask AI'}</button>
        </div>
      </label>
      <div>{examples.map((x) => <button type="button" key={x} className="src" onClick={() => ask(x)}>{x}</button>)}</div>
      {asking && <Loading text="Reading this patient's records…" />}
      {answer && (
        <div className="card mt" style={{ background: '#fff' }}>
          <span className="tag" style={{ fontSize: 12 }}>AI-generated answer – Doctor review required.</span>
          <div className="body">{answer.answer}</div>
          <Sources sources={answer.sources} onError={setErr} />
        </div>
      )}
      <div className="muted small mt">The AI only summarises existing records. It never diagnoses or prescribes.</div>
    </div>
  );
}
