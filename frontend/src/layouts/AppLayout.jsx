import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity, BedDouble, BarChart3, Building2, ClipboardList, FileText, HeartPulse, Home, LogOut, Receipt,
  Search, Settings, ShieldCheck, Stethoscope, UserPlus, Users, Wallet, History, DoorOpen, ListOrdered, FilePlus, FileClock, Banknote, UserCog, Tags, TrendingUp,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import { Logo, useDebounced, Pid } from '../components/ui';
import { Badge } from '../components/ui';
import { VoiceLangSelect } from '../components/VoiceField';

const I = (C) => <C size={18} />;

const MENUS = {
  reception: [
    { to: '/dashboard', label: 'Dashboard', icon: Home },
    { group: 'Patients' },
    { to: '/patients/new', label: 'New Patient', icon: UserPlus, sub: true },
    { to: '/patients', label: 'Search Patient', icon: Search, sub: true, end: true },
    { to: '/patients/history', label: 'Patient History', icon: History, sub: true },
    { group: 'Visits' },
    { to: '/visits/new?type=NEW', label: 'New Case', icon: FilePlus, sub: true, match: 'NEW' },
    { to: '/visits/new?type=OLD', label: 'Old Case', icon: FileClock, sub: true, match: 'OLD' },
    { to: '/queue', label: 'Queue', icon: ListOrdered },
    { group: 'Admissions' },
    { to: '/admissions/new', label: 'New Admission', icon: BedDouble, sub: true },
    { to: '/admissions/rooms', label: 'Rooms', icon: DoorOpen, sub: true },
    { to: '/admissions', label: 'Current Admissions', icon: ClipboardList, sub: true, end: true },
    { group: 'Billing' },
    { to: '/billing/payments', label: 'Payments', icon: Wallet, sub: true },
    { to: '/billing/pending', label: 'Pending Bills', icon: Receipt, sub: true },
    { to: '/billing/final', label: 'Final Bills', icon: FileText, sub: true },
    { to: '/billing/cash-closing', label: 'Daily Cash Closing', icon: Banknote, sub: true },
    { to: '/reports', label: 'Reports', icon: BarChart3 },
    { to: '/settings', label: 'Settings', icon: Settings },
  ],
  doctor: [
    { to: '/doctor', label: "Today's Queue", icon: Stethoscope, end: true },
    { to: '/patients', label: 'Patients & History', icon: Users, end: true },
    { to: '/settings', label: 'Settings', icon: Settings },
  ],
  admin: [
    { to: '/admin', label: 'Dashboard', icon: Home, end: true },
    { to: '/admin/revenue', label: 'Monthly Revenue', icon: TrendingUp },
    { to: '/admin/cash-closing', label: 'Cash Closing', icon: Banknote },
    { to: '/patients', label: 'Patients', icon: Users, end: true },
    { to: '/admissions', label: 'Admissions', icon: ClipboardList, end: true },
    { to: '/admissions/rooms', label: 'Rooms & Rates', icon: DoorOpen },
    { to: '/billing/pending', label: 'Pending Bills', icon: Receipt },
    { to: '/reports', label: 'Reports', icon: BarChart3 },
    { group: 'Administration' },
    { to: '/admin/doctors', label: 'Doctors', icon: UserCog, sub: true },
    { to: '/admin/services', label: 'Charges & Services', icon: Tags, sub: true },
    { to: '/admin/settings', label: 'Hospital Settings', icon: Building2, sub: true },
    { to: '/admin/audit', label: 'Audit Log', icon: ShieldCheck, sub: true },
  ],
};

function GlobalSearch() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState([]);
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const d = useDebounced(q.trim(), 250);
  const box = useRef();

  useEffect(() => {
    if (d.length < 2) { setRows([]); return; }
    api.get(`/patients?q=${encodeURIComponent(d)}`).then((r) => { setRows(r.slice(0, 8)); setOpen(true); }).catch(() => setRows([]));
  }, [d]);
  useEffect(() => {
    const h = (e) => box.current && !box.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);

  return (
    <div className="gsearch" ref={box}>
      <Search size={17} />
      <input placeholder="Search patient by ID, mobile or name…" value={q} onChange={(e) => setQ(e.target.value)} onFocus={() => rows.length && setOpen(true)} aria-label="Search patients" />
      {open && d.length >= 2 && (
        <div className="drop">
          {rows.length ? rows.map((p) => (
            <button key={p.id} onClick={() => { setOpen(false); setQ(''); nav(`/patients/${p.id}`); }}>
              <Pid>{p.patient_code}</Pid> <b>{p.full_name}</b> <span className="muted small">· {p.mobile} · {p.village}</span>{' '}
              {p.current_status && <Badge status={p.current_status} />}
            </button>
          )) : <div className="empty">No matching patient found.</div>}
        </div>
      )}
    </div>
  );
}

export default function AppLayout() {
  const { user, settings, logout } = useAuth();
  const menu = MENUS[user.role] || [];
  const name = settings.hospital_name || 'Manav Hospital';
  const roleLabel = { reception: 'Reception', doctor: 'Doctor', admin: 'Administrator' }[user.role];

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <div className="logo" style={{ color: 'var(--navy)' }}><Logo size={24} /></div>
          <div><b>{name.toUpperCase()}</b><span>Hospital Management System</span></div>
        </div>
        <nav className="nav" aria-label="Main">
          {menu.map((m, i) => (m.group
            ? <div className="nav-group" key={i}>{m.group}</div>
            : (
              <NavLink key={m.to} to={m.to} end={m.end} className={({ isActive }) => `${m.sub ? 'sub' : ''} ${isActive && (!m.match || window.location.search.includes(m.match)) ? 'active' : ''}`}
                title={m.label}>
                {I(m.icon)}<span>{m.label}</span>
              </NavLink>
            )))}
        </nav>
      </aside>
      <div className="main">
        <header className="top">
          {user.role === 'admin' || user.role === 'reception' || user.role === 'doctor' ? <GlobalSearch /> : <span />}
          <div className="gap">
            {user.role !== 'admin' && <VoiceLangSelect />}
            <div className="right"><div className="bold">{user.name}</div><div className="muted small">{roleLabel}</div></div>
            <button className="btn sec sm" onClick={() => logout()}><LogOut size={16} /> Sign out</button>
          </div>
        </header>
        <main className="page"><Outlet /></main>
        <footer className="foot"><HeartPulse size={14} style={{ verticalAlign: -2 }} /> {name} · Hospital Management System · Confidential patient information – authorised use only.</footer>
      </div>
    </div>
  );
}
