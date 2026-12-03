const PDFDocument = require('pdfkit');

const NAVY = '#0B2A5B';
const LIGHT = '#E8F1FB';
const GRAY = '#5B6472';
const LINE = '#C9D3E0';

// Standard PDF fonts have no rupee glyph, so documents print "Rs.".
const rs = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');
const fmtDateTime = (d) => (d ? `${fmtDate(d)}, ${new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : '-');

function start(res, filename, options = {}) {
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: filename }, ...options });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store');
  doc.pipe(res);
  return doc;
}

function header(doc, s, title) {
  doc.rect(0, 0, doc.page.width, 92).fill(NAVY);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(22).text(s.hospital_name.toUpperCase(), 40, 24);
  doc.font('Helvetica').fontSize(9)
    .text(s.hospital_address, 40, 54)
    .text(`Phone: ${s.hospital_phone}    Email: ${s.hospital_email}`, 40, 68);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(15).text(title, 40, 110);
  doc.moveTo(40, 134).lineTo(doc.page.width - 40, 134).strokeColor(NAVY).lineWidth(1.2).stroke();
  doc.y = 146;
  doc.x = 40;
}

// Two-column key/value block.
function pairs(doc, rows) {
  const colW = (doc.page.width - 80) / 2;
  let y = doc.y;
  for (let i = 0; i < rows.length; i += 2) {
    [rows[i], rows[i + 1]].forEach((r, j) => {
      if (!r) return;
      const x = 40 + j * colW;
      doc.fillColor(GRAY).font('Helvetica').fontSize(8.5).text(r[0].toUpperCase(), x, y, { width: colW - 10 });
      doc.fillColor('#111').font('Helvetica-Bold').fontSize(10.5).text(String(r[1] ?? '-'), x, y + 11, { width: colW - 10 });
    });
    y += 36;
  }
  doc.y = y + 4;
  doc.x = 40;
}

function table(doc, cols, rows) {
  const x0 = 40;
  const w = cols.reduce((s, c) => s + c.w, 0);
  let y = doc.y;
  doc.rect(x0, y, w, 22).fill(LIGHT);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(9);
  let x = x0;
  cols.forEach((c) => { doc.text(c.label, x + 6, y + 7, { width: c.w - 12, align: c.align || 'left' }); x += c.w; });
  y += 22;
  doc.font('Helvetica').fontSize(9.5).fillColor('#111');
  rows.forEach((r) => {
    const h = Math.max(...cols.map((c, i) => doc.heightOfString(String(r[i] ?? ''), { width: c.w - 12 }))) + 12;
    if (y + h > doc.page.height - 130) { doc.addPage(); y = 40; }
    x = x0;
    cols.forEach((c, i) => { doc.fillColor('#111').text(String(r[i] ?? ''), x + 6, y + 6, { width: c.w - 12, align: c.align || 'left' }); x += c.w; });
    y += h;
    doc.moveTo(x0, y).lineTo(x0 + w, y).strokeColor(LINE).lineWidth(0.5).stroke();
  });
  doc.y = y + 12;
  doc.x = 40;
}

function totals(doc, rows) {
  const w = 230;
  const x = doc.page.width - 40 - w;
  rows.forEach(([label, value, strong]) => {
    const y = doc.y;
    doc.fillColor(strong ? NAVY : '#111').font(strong ? 'Helvetica-Bold' : 'Helvetica').fontSize(strong ? 12 : 10)
      .text(label, x, y, { width: 110 }).text(value, x + 110, y, { width: w - 110, align: 'right' });
    doc.y = y + (strong ? 20 : 16);
  });
  doc.x = 40;
}

function section(doc, title, body) {
  if (doc.y > doc.page.height - 150) doc.addPage();
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text(title, 40, doc.y + 6);
  doc.fillColor('#111').font('Helvetica').fontSize(10).text(body || '-', 40, doc.y + 3, { width: doc.page.width - 80 });
  doc.moveDown(0.5);
}

function footer(doc, s, { signature = true } = {}) {
  const y = doc.page.height - 110;
  if (doc.y > y - 10) { doc.addPage(); }
  if (signature) {
    doc.moveTo(doc.page.width - 220, y + 20).lineTo(doc.page.width - 40, y + 20).strokeColor('#111').lineWidth(0.6).stroke();
    doc.fillColor(GRAY).font('Helvetica').fontSize(9).text('Authorized Signature', doc.page.width - 220, y + 25, { width: 180, align: 'center' });
  }
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11)
    .text(`Thank you for choosing ${s.hospital_name}`, 40, y + 55, { width: doc.page.width - 80, align: 'center' });
  doc.fillColor(GRAY).font('Helvetica').fontSize(8)
    .text('This is a computer-generated document.', 40, y + 71, { width: doc.page.width - 80, align: 'center' });
}

function patientBlock(doc, p, extra = []) {
  pairs(doc, [
    ['Patient ID', p.patient_code], ['Patient name', p.full_name],
    ['Age / Gender', `${p.age_display ?? '-'} / ${p.gender}`], ['Mobile', p.mobile],
    ...extra,
  ]);
}

function receiptPdf(res, { settings: s, patient, payment, invoice, doctorName }) {
  const doc = start(res, `${payment.receipt_no}.pdf`);
  header(doc, s, payment.kind === 'CONSULTATION' ? 'PAYMENT RECEIPT – CONSULTATION' : 'PAYMENT RECEIPT');
  patientBlock(doc, patient, [
    ['Receipt No.', payment.receipt_no], ['Date', fmtDateTime(payment.created_at)],
    ['Invoice No.', invoice.invoice_no], ['Doctor', doctorName || '-'],
  ]);
  table(doc, [
    { label: 'Description', w: 335 }, { label: 'Payment method', w: 100 }, { label: 'Amount', w: 80, align: 'right' },
  ], [[payment.kind === 'CONSULTATION' ? 'Consultation fee' : 'Final bill settlement', payment.method + (payment.reference ? ` (${payment.reference})` : ''), rs(payment.amount)]]);
  totals(doc, [['Amount received', rs(payment.amount), true]]);
  footer(doc, s);
  doc.end();
}

function invoicePdf(res, { settings: s, patient, bill, doctorName, admission, room }) {
  const doc = start(res, `${bill.invoice.invoice_no}.pdf`);
  header(doc, s, bill.invoice.status === 'FINAL' ? 'FINAL INVOICE' : 'PATIENT BILL (NOT FINAL)');
  patientBlock(doc, patient, [
    ['Invoice No.', bill.invoice.invoice_no], ['Date', fmtDate(bill.invoice.finalized_at || new Date())],
    ['Doctor', doctorName || '-'],
    ...(admission ? [['Admission', `${admission.admission_code} – Room ${room.room_no} (${room.ac})`]] : []),
  ]);
  table(doc, [
    { label: 'Service', w: 295 }, { label: 'Status', w: 70 }, { label: 'Amount', w: 150, align: 'right' },
  ], bill.items.map((i) => [i.description, i.status === 'PAID' ? 'Paid' : 'Pending', rs(i.amount)]));
  totals(doc, [
    ['Subtotal', rs(bill.total)], ['Paid', rs(bill.paid)], ['Outstanding', rs(bill.outstanding), true],
  ]);
  if (bill.payments.length) {
    doc.moveDown(0.5);
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text('Payments', 40);
    doc.moveDown(0.3);
    table(doc, [
      { label: 'Receipt', w: 110 }, { label: 'Date', w: 150 }, { label: 'Method', w: 100 }, { label: 'Amount', w: 155, align: 'right' },
    ], bill.payments.map((p) => [p.receipt_no, fmtDateTime(p.created_at), p.method, rs(p.amount)]));
  }
  footer(doc, s);
  doc.end();
}

function tokenPdf(res, { settings: s, patient, encounter, doctorName }) {
  const doc = start(res, `token-${encounter.token_no}.pdf`, { size: [227, 330], margin: 16 });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(14).text(s.hospital_name.toUpperCase(), { align: 'center' });
  doc.fillColor(GRAY).font('Helvetica').fontSize(7.5).text(s.hospital_address, { align: 'center' });
  doc.moveDown(0.8).fillColor(GRAY).fontSize(9).text('TOKEN', { align: 'center' });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(54).text(String(encounter.token_no).padStart(3, '0'), { align: 'center' });
  doc.fillColor('#111').font('Helvetica').fontSize(10)
    .text(`Patient: ${patient.full_name}`, { align: 'center' })
    .text(`ID: ${patient.patient_code}`, { align: 'center' })
    .text(`Doctor: ${doctorName || '-'}`, { align: 'center' })
    .text(fmtDateTime(encounter.created_at), { align: 'center' });
  doc.moveDown(0.8).fillColor(GRAY).fontSize(8.5).text('Please wait for your consultation.', { align: 'center' });
  doc.end();
}

function dischargePdf(res, { settings: s, patient, admission, room, doctorName, consultation, medicines, bill }) {
  const doc = start(res, `discharge-${admission.admission_code}.pdf`);
  header(doc, s, 'DISCHARGE SUMMARY');
  patientBlock(doc, patient, [
    ['Admission ID', admission.admission_code], ['Room', `${room.room_no} (${room.room_type}, ${room.ac})`],
    ['Admission date', fmtDateTime(admission.admitted_at)], ['Discharge date', fmtDateTime(admission.discharged_at)],
    ['Treating doctor', doctorName || '-'], ['Invoice No.', bill?.invoice?.invoice_no || '-'],
  ]);
  section(doc, 'Diagnosis', consultation?.diagnosis);
  section(doc, 'Treatment summary / Doctor notes', consultation?.notes);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text('Medicines', 40, doc.y + 6);
  doc.moveDown(0.3);
  if (medicines?.length) {
    table(doc, [
      { label: 'Medicine', w: 195 }, { label: 'Dosage', w: 100 }, { label: 'Frequency', w: 120 }, { label: 'Duration', w: 100 },
    ], medicines.map((m) => [m.name, m.dosage, m.frequency, m.duration]));
  } else {
    doc.fillColor('#111').font('Helvetica').fontSize(10).text('-', 40);
  }
  section(doc, 'Follow-up instructions', consultation?.followup_date ? `Please visit for follow-up on ${fmtDate(consultation.followup_date)}.` : 'As advised by the doctor.');
  footer(doc, s);
  doc.end();
}

module.exports = { receiptPdf, invoicePdf, tokenPdf, dischargePdf };
