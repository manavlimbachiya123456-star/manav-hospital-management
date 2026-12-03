import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, hasToken, setToken, setUnauthorizedHandler } from '../services/api';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

const IDLE_MS = 30 * 60 * 1000; // automatic sign-out after 30 minutes without activity

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState({ hospital_name: 'Manav Hospital' });
  const [ready, setReady] = useState(!hasToken());
  const [notice, setNotice] = useState('');
  const timer = useRef();

  const logout = useCallback((msg = '') => {
    setToken(null); setUser(null); setNotice(msg);
  }, []);

  useEffect(() => { setUnauthorizedHandler(() => logout('Your session has expired. Please sign in again.')); }, [logout]);

  useEffect(() => {
    api.get('/settings').then(setSettings).catch(() => {});
    if (!hasToken()) return;
    api.get('/auth/me').then((r) => { setUser(r.user); setSettings(r.settings); }).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    const reset = () => { clearTimeout(timer.current); timer.current = setTimeout(() => logout('You were signed out after 30 minutes of inactivity.'), IDLE_MS); };
    const evs = ['click', 'keydown', 'mousemove', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, reset));
    reset();
    return () => { evs.forEach((e) => window.removeEventListener(e, reset)); clearTimeout(timer.current); };
  }, [user, logout]);

  const login = async (username, password, role) => {
    const r = await api.post('/auth/login', { username, password, role });
    setToken(r.token); setNotice(''); setUser(r.user);
    api.get('/settings').then(setSettings).catch(() => {});
    return r.user;
  };

  const value = useMemo(() => ({ user, settings, setSettings, ready, login, logout, notice }), [user, settings, ready, notice, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
