import { Link } from 'react-router-dom';
import { BedDouble, FilePlus, FileClock, UserPlus } from 'lucide-react';
import { api } from '../services/api';
import useLoad from '../hooks/useLoad';
import { money, fmtTime, token3, CASE } from '../utils/format';
import { Alert, Badge, CaseTag, Loading, PageHead, PatientLink, Stat, Table } from '../components/ui';

export default function Dashboard() {
  const d = useLoad(() => api.get('/dashboard/reception'), [], 20000);
  const q = useLoad(() => api.get('/queue'), [], 20000);
  const req = useLoad(() => api.get('/admissions/requests'), [], 20000);
  const s = d.data;

  return (
    <>
      <PageHead title="Reception Dashboard" sub="Today at a glance">
        <Link className="btn lg" to="/patients/new"><UserPlus size={18} /> New Patient</Link>
        <Link className="btn sec lg" to="/visits/new?type=NEW"><FilePlus size={18} /> New Case</Link>
        <Link className="btn sec lg" to="/visits/new?type=OLD"><FileClock size={18} /> Old Case</Link>
      </PageHead>
      <Alert>{d.error}</Alert>
      {!s ? <Loading /> : (
        <div className="stats">
          <Stat label="Today's Patients" value={s.today_patients} />
          <Stat label="Waiting" value={s.waiting} tone="warn" />
          <Stat label="In Consultation" value={s.in_consultation} tone="info" />
          <Stat label="Completed" value={s.completed} tone="good" />
          <Stat label="Admitted" value={s.admitted} tone="info" />
          <Stat label="Pending Bills" value={money(s.pending_bills)} tone="warn" />
          <Stat label="Today's Collection" value={money(s.today_collection)} tone="good" />
        </div>
      )}
      {req.data?.length > 0 && (
        <div className="alert warn spread">
          <span><BedDouble size={16} style={{ verticalAlign: -3 }} /> <b>{req.data.length}</b> patient{req.data.length > 1 ? 's' : ''} waiting for admission (requested by the doctor).</span>
          <Link className="btn sm" to="/admissions/new">Admit Patient</Link>
        </div>
      )}
      <div className="card">
        <div className="spread"><h2>Live Queue</h2><Link to="/queue">Open full queue →</Link></div>
        <Table
          rows={q.data || []} empty="No patients in the queue yet today."
          cols={[
            { h: 'Token', r: (r) => <b>{token3(r.token_no)}</b> },
            { h: 'Patient', r: (r) => <PatientLink p={r.patient} /> },
            { h: 'Case', r: (r) => <CaseTag r={r} /> },
            { h: 'Doctor', r: (r) => r.doctor_name },
            { h: 'Time', r: (r) => fmtTime(r.time) },
            { h: 'Status', r: (r) => <Badge status={r.status} /> },
          ]}
        />
      </div>
    </>
  );
}
