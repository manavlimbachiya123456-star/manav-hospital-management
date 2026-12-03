# Manav Hospital – Hospital Management System (MVP)

Replaces the manual counter, consultation, admission, room and billing process with one web application.

| Part | Tech | Port |
|------|------|------|
| `frontend/` | React 18 + Vite | 5173 |
| `backend/` | Node.js + Express + MongoDB (Mongoose) | 5000 |
| `ai-service/` | FastAPI + Gemini 2.5 Flash RAG (ChromaDB) | 8000 |

## Quick start

You need Node 20+, Python 3.11+ and MongoDB (local or Atlas).

```bash
# 1. MongoDB (skip if you use Atlas). A single-node replica set enables transactions:
docker compose up -d            # uses docker-compose.yml in this folder

# 2. Backend
cd backend
cp .env.example .env            # then set JWT_SECRET, AI_SERVICE_KEY, MONGODB_URI
npm install
                  # creates admin / reception / 2 doctors + sample rooms – PASSWORDS ARE PRINTED ONCE
npm run dev

# 3. AI service
cd ../ai-service
python -m venv npm run seed  .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env            # paste GEMINI_API_KEY; AI_SERVICE_KEY must equal the backend value
uvicorn main:app --port 8000

# 4. Frontend
cd ../frontend
npm install
npm run dev                     # open http://localhost:5173
```

Seeded usernames: `admin`, `reception`, `dr.patel`, `dr.shah` (choose the matching role on the login screen).
Set `SEED_PASSWORD=...` before `npm run seed` to choose one password for all of them, otherwise random ones are printed.
After first login: **Admin → Hospital Settings** to set the hospital address, phone, email and the consultation charges
(New case / Old case), and **Admin → Rooms & Rates** to edit the sample rooms.

## Patient journey (all connected end to end)

Registration → search / duplicate check → New or Old case → consultation fee payment → receipt + token → live queue →
doctor opens patient (history, previous medicines, reports, AI summary) → consultation (symptoms, vitals, diagnosis,
medicines, notes, report upload) → **OPD**: final bill, or **Admission**: room allocation → charges → discharge →
final bill → full payment → invoice PDF → visit closed. Room becomes Available on discharge.

## Roles

- **Reception** – patients, visits, payments, tokens, queue, admissions, rooms, charges, final bills, invoices, discharge.
- **Doctor** – own queue, medical history, consultation, reports, AI summary / questions. Cannot see or change any money.
- **Admin** – dashboard and revenue, configure fees / rooms / services / doctors / hospital info, audit log.

## Security

JWT auth with expiry (8 h) and 30-minute idle sign-out in the browser · bcrypt password hashing · role checks on **every
API route** (not only in the UI) · user re-checked in the database on every request (deactivated users lose access at once) ·
medical files are stored under random names outside any public folder and are only served through an authenticated,
audited endpoint (file signature checked on upload; PDF/JPG/PNG, 15 MB max) · append-only audit log (schema blocks
update/delete) · login rate limiting · Helmet headers · the AI service accepts calls only with a shared secret and every
query is filtered to one patient's records.

## AI / RAG

Report PDFs (text extraction, OCR fallback for scans) and completed consultations are chunked, embedded and stored per
patient. The doctor sees a summary and can ask questions; answers cite the source documents (click to open the original).
The AI never diagnoses or prescribes and is always labelled *AI-generated – doctor review required*. If the AI service is
down, the rest of the system keeps working and a friendly message is shown.
**Token limit:** context and output are capped (`MAX_CONTEXT_CHARS`, `MAX_OUTPUT_TOKENS`, `RETRIEVAL_TOP_K` in `ai-service/.env`).
`AI_FAKE=1` runs the service offline with a stub model (used by the tests).

## Admin: monthly revenue analysis

**Admin → Monthly Revenue** (`/admin/revenue`): pick any month (or step with the arrows) to see total income, change vs the
previous month, average per working day, best day, patients seen, income per visit and pending bills; income by source
(consultation / doctor fees / room / other) and by payment method (cash / UPI / card); a day-by-day chart; income per doctor;
and a 12-month trend table (click a month to open it). **Export CSV** downloads every receipt of the month with a total
for your accountant; **Print** gives a clean page you can save as PDF. "Income" always means money actually collected.
API (admin only): `GET /api/admin/revenue/monthly?month=YYYY-MM`, `/trend?months=12`, `/export.csv?month=YYYY-MM`.

## Billing rules

Every charge belongs to a patient, visit and (if admitted) admission. Every payment is its own transaction record – nothing
is overwritten. No partial payments in this MVP: the final bill collects the full outstanding amount. Room charges are
recalculated from the admission date to today (minimum 1 day) and frozen at final billing.

## Tests

```bash
cd backend && npm test                       # end-to-end API test (downloads a temporary MongoDB the first time)
cd ai-service && AI_FAKE=1 AI_SERVICE_KEY=k python -m pytest tests -q
```
To run the API test against your own empty database instead, set `TEST_MONGODB_URI` (the database name must end in `_test`).

## Production notes

- Use MongoDB **Atlas or a replica set** so billing and admission steps run in transactions (a standalone `mongod` works but
  prints a warning and falls back to ordered writes).
- Serve the frontend (`npm run build` → `frontend/dist`) from HTTPS, set `CORS_ORIGIN` to that address, keep `uploads/`
  and the AI vector store (`ai-service`) on persistent disks, and back up MongoDB daily.
- Change every seeded password and never commit `.env` files.

## Adding modules later

Each domain has its own model, service, controller and route file, so Pharmacy, Laboratory, Insurance, online appointments,
a patient app, WhatsApp or ABDM can be added as new route/service modules without touching the existing flow.
$env:SEED_PASSWORD="12345"
npm run seed