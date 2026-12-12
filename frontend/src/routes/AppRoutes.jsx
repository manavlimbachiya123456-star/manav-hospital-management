import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { Loading } from '../components/ui';
import AppLayout from '../layouts/AppLayout';
import Login, { HOME } from '../pages/Login';
import Dashboard from '../pages/Dashboard';
import { PatientNew, PatientSearch, PatientProfile } from '../pages/Patients';
import { VisitNew, Queue } from '../pages/Visits';
import { DoctorHome, Consultation } from '../pages/Doctor';
import { AdmissionNew, AdmissionsCurrent, AdmissionDetail, Rooms } from '../pages/Admissions';
import { BillList, BillDetail, PaymentsList } from '../pages/Billing';
import { Reports, SettingsPage } from '../pages/Reports';
import Revenue from '../pages/Revenue';
import CashClosing from '../pages/CashClosing';
import CashClosings from '../pages/CashClosings';
import { AdminDashboard, AdminDoctors, AdminServices, AdminSettings, AdminAudit } from '../pages/Admin';

function Guard({ roles, children }) {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.role)) return <Navigate to={HOME[user.role]} replace />;
  return children;
}
const G = (roles, el) => <Guard roles={roles}>{el}</Guard>;
const REC = ['reception']; const DOC = ['doctor']; const ADM = ['admin'];
const ALL = ['reception', 'doctor', 'admin']; const FIN = ['reception', 'admin'];

export default function AppRoutes() {
  const { user, ready } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<Guard roles={ALL}><AppLayout /></Guard>}>
        <Route path="/dashboard" element={G(REC, <Dashboard />)} />
        <Route path="/patients" element={G(ALL, <PatientSearch />)} />
        <Route path="/patients/history" element={G(ALL, <PatientSearch history />)} />
        <Route path="/patients/new" element={G(REC, <PatientNew />)} />
        <Route path="/patients/:id" element={G(ALL, <PatientProfile />)} />
        <Route path="/visits/new" element={G(REC, <VisitNew />)} />
        <Route path="/queue" element={G(REC, <Queue />)} />
        <Route path="/doctor" element={G(DOC, <DoctorHome />)} />
        <Route path="/doctor/consultation/:id" element={G(DOC, <Consultation />)} />
        <Route path="/admissions" element={G(FIN, <AdmissionsCurrent />)} />
        <Route path="/admissions/new" element={G(REC, <AdmissionNew />)} />
        <Route path="/admissions/rooms" element={G(FIN, <Rooms />)} />
        <Route path="/admissions/:id" element={G(FIN, <AdmissionDetail />)} />
        <Route path="/billing/cash-closing" element={G(REC, <CashClosing />)} />
        <Route path="/billing/payments" element={G(FIN, <PaymentsList />)} />
        <Route path="/billing/pending" element={G(FIN, <BillList kind="pending" />)} />
        <Route path="/billing/final" element={G(FIN, <BillList kind="final" />)} />
        <Route path="/billing/:encId" element={G(FIN, <BillDetail />)} />
        <Route path="/reports" element={G(FIN, <Reports />)} />
        <Route path="/settings" element={G(['reception', 'doctor'], <SettingsPage />)} />
        <Route path="/admin" element={G(ADM, <AdminDashboard />)} />
        <Route path="/admin/cash-closing" element={G(ADM, <CashClosings />)} />
        <Route path="/admin/revenue" element={G(ADM, <Revenue />)} />
        <Route path="/admin/doctors" element={G(ADM, <AdminDoctors />)} />
        <Route path="/admin/services" element={G(ADM, <AdminServices />)} />
        <Route path="/admin/settings" element={G(ADM, <AdminSettings />)} />
        <Route path="/admin/audit" element={G(ADM, <AdminAudit />)} />
      </Route>
      <Route path="*" element={ready && user ? <Navigate to={HOME[user.role]} replace /> : <Navigate to="/login" replace />} />
    </Routes>
  );
}
