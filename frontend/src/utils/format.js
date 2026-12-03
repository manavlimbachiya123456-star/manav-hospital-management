const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
export const money = (n) => `₹${inr.format(Number(n || 0))}`;

const D = { day: '2-digit', month: 'short', year: 'numeric' };
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', D) : '–');
export const fmtTime = (d) => (d ? new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '–');
export const fmtDateTime = (d) => (d ? `${fmtDate(d)}, ${fmtTime(d)}` : '–');
export const isoToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const toInputDate = (d) => { if (!d) return ''; const x = new Date(d); return new Date(x.getTime() - x.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const token3 = (n) => (n == null ? '–' : String(n).padStart(3, '0'));

export const STATUS = {
  WAITING: ['Waiting', 'yellow'], IN_CONSULTATION: ['In Consultation', 'blue'], COMPLETED: ['Completed', 'green'],
  ADMITTED: ['Admitted', 'blue'], CLOSED: ['Closed', 'green'], CANCELLED: ['Cancelled', 'red'], PAYMENT_PENDING: ['Payment Pending', 'yellow'],
  DISCHARGED: ['Discharged', 'green'], AVAILABLE: ['Available', 'green'], OCCUPIED: ['Occupied', 'red'], MAINTENANCE: ['Maintenance', 'yellow'],
  PAID: ['Paid', 'green'], PENDING: ['Pending', 'yellow'], OPEN: ['Open', 'yellow'], FINAL: ['Final', 'green'],
};
export const CASE = { NEW: 'New', OLD: 'Old' };
