import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Logo, Alert, Field } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import { Lock } from 'lucide-react';

export const HOME = { reception: '/dashboard', doctor: '/doctor', admin: '/admin' };

export default function Login() {
  const { user, login, settings, notice } = useAuth();
  const [f, setF] = useState({ username: '', password: '', role: 'reception' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={HOME[user.role]} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setErr(''); setBusy(true);
    try { await login(f.username, f.password, f.role); } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <div className="login">
      <form className="box" onSubmit={submit}>
        <div className="head">
          <div className="logo" style={{ color: '#fff' }}><Logo size={38} /></div>
          <h1>{(settings.hospital_name || 'Manav Hospital').toUpperCase()}</h1>
          <div className="muted">Hospital Management System</div>
        </div>
        <Alert kind="info">{notice}</Alert>
        <Alert>{err}</Alert>
        <Field label="Username / Mobile" required>
          <input value={f.username} onChange={set('username')} autoComplete="username" autoFocus required />
        </Field>
        <Field label="Password" required>
          <input type="password" value={f.password} onChange={set('password')} autoComplete="current-password" required />
        </Field>
        <Field label="Role" required>
          <select value={f.role} onChange={set('role')}>
            <option value="reception">Reception / Counter</option>
            <option value="doctor">Doctor</option>
            <option value="admin">Admin / Hospital Owner</option>
          </select>
        </Field>
        <button className="btn lg block" disabled={busy}>{busy ? 'Signing in…' : 'LOGIN'}</button>
        <div className="muted small" style={{ textAlign: 'center', marginTop: 16 }}><Lock size={13} style={{ verticalAlign: -2 }} /> Secure Hospital System</div>
      </form>
    </div>
  );
}
