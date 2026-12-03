import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Mic, Square } from 'lucide-react';

// Voice typing uses the browser's built-in speech recognition (Chrome / Edge). Nothing to install.
const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

export const VOICE_LANGS = [['en-IN', 'English'], ['hi-IN', 'हिन्दी (Hindi)'], ['gu-IN', 'ગુજરાતી (Gujarati)']];
const KEY = 'mh_voice_lang';
const listeners = new Set();
const read = () => { try { return localStorage.getItem(KEY) || 'en-IN'; } catch { return 'en-IN'; } };
let current = read();

export function setVoiceLang(l) {
  current = l;
  try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  listeners.forEach((f) => f());
}
export const useVoiceLang = () => useSyncExternalStore((f) => { listeners.add(f); return () => { listeners.delete(f); }; }, () => current);
export const voiceSupported = !!SR;

const ERRORS = {
  'not-allowed': 'Microphone is blocked. Click the lock icon in the address bar and allow the microphone.',
  'service-not-allowed': 'Microphone is blocked. Click the lock icon in the address bar and allow the microphone.',
  'no-speech': 'No speech heard. Click the microphone and try again.',
  network: 'Voice typing needs an internet connection.',
  'audio-capture': 'No microphone was found.',
};

// A text box or text area with a microphone button. `onChange` receives the new text (not an event).
// `title` cleans the result for names and places (Title Case, no punctuation).
export function VoiceField({ value, onChange, multiline = false, title = false, label, required, error, ...rest }) {
  const lang = useVoiceLang();
  const [on, setOn] = useState(false);
  const [msg, setMsg] = useState('');
  const rec = useRef(null);
  const base = useRef('');
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => () => rec.current?.abort(), []);

  const clean = (t) => (title ? t.replace(/[.,!?;:]/g, '').replace(/(^|\s)(\p{L})/gu, (m, s, c) => s + c.toUpperCase()) : t);

  const start = () => {
    setMsg('');
    const r = new SR();
    r.lang = lang; r.interimResults = true; r.continuous = multiline; r.maxAlternatives = 1;
    base.current = value ? `${value.replace(/\s+$/, '')} ` : '';
    r.onresult = (e) => {
      let t = '';
      for (let i = 0; i < e.results.length; i += 1) t += e.results[i][0].transcript;
      change.current(base.current + clean(t.trim()));
    };
    r.onerror = (e) => setMsg(ERRORS[e.error] || 'Voice typing stopped. Please try again.');
    r.onend = () => setOn(false);
    rec.current = r;
    try { r.start(); setOn(true); } catch { setMsg('Voice typing could not start. Please try again.'); }
  };
  const toggle = () => (on ? rec.current?.stop() : start());

  const Tag = multiline ? 'textarea' : 'input';
  return (
    <label className="f">
      {label}{required && <span className="req"> *</span>}
      <div className="voice">
        <Tag {...rest} value={value} onChange={(e) => onChange(e.target.value)} />
        <button
          type="button" className={`mic ${on ? 'on' : ''}`} onClick={toggle} disabled={!SR}
          aria-label={on ? 'Stop voice typing' : 'Start voice typing'}
          title={SR ? (on ? 'Click to stop' : 'Speak to type') : 'Voice typing needs Chrome or Edge'}
        >
          {on ? <Square size={15} /> : <Mic size={17} />}
        </button>
      </div>
      {on && <div className="small muted">Listening… speak now, click again to stop.</div>}
      {msg && <div className="err">{msg}</div>}
      {error && <div className="err">{error}</div>}
    </label>
  );
}

export function VoiceLangSelect() {
  const lang = useVoiceLang();
  if (!SR) return null;
  return (
    <label className="gap small muted" style={{ margin: 0, gap: 6 }} title="Language used for voice typing">
      <Mic size={15} />
      <select className="voice-lang" value={lang} onChange={(e) => setVoiceLang(e.target.value)} aria-label="Voice typing language">
        {VOICE_LANGS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
      </select>
    </label>
  );
}
