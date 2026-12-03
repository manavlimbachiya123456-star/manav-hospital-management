"""Offline RAG tests (AI_FAKE=1: hash embeddings + stub LLM). Run: AI_FAKE=1 python -m pytest tests -q"""
import os, tempfile
os.environ.update(AI_FAKE="1", AI_SERVICE_KEY="k", CHROMA_PATH=tempfile.mkdtemp())
from fastapi.testclient import TestClient
from main import app
from document_processing.chunking import chunk_text

H = {"X-Service-Key": "k"}
c = TestClient(app)

def ingest(pid, doc, title, date, text):
    r = c.post("/ingest/text", headers=H, json=dict(patient_id=pid, doc_id=doc, title=title, doc_date=date, doc_type="report", text=text))
    assert r.status_code == 200, r.text

def test_auth_required():
    assert c.post("/summary", json={"patient_id": "1"}).status_code == 401
    assert c.post("/summary", headers={"X-Service-Key": "bad"}, json={"patient_id": "1"}).status_code == 401

def test_chunking_overlap_and_size():
    text = "\n\n".join(f"Paragraph {i}. " + "word " * 60 for i in range(20))
    ch = chunk_text(text, 600, 80)
    assert len(ch) > 3 and all(len(x) < 800 for x in ch)

def test_empty_patient():
    r = c.post("/summary", headers=H, json={"patient_id": "none"}).json()
    assert r["doc_count"] == 0 and r["sources"] == []

def test_patient_isolation_and_sources():
    ingest("1", "report-1", "Blood Report – 2026-10-10", "2026-10-10", "Haemoglobin 9.1 g/dL. Platelets low. Dengue NS1 positive.")
    ingest("1", "consult-2", "Consultation – 2026-09-25", "2026-09-25", "Diagnosis: Stomach pain. Prescription: Pantoprazole 40mg OD.")
    ingest("2", "report-9", "Secret Report – 2026-10-01", "2026-10-01", "Patient two has a SECRETWORD condition and takes Zyxomab.")
    a = c.post("/ask", headers=H, json={"patient_id": "1", "question": "What is the haemoglobin value?"}).json()
    assert a["sources"] and all(s["doc_id"] in ("report-1", "consult-2") for s in a["sources"])
    assert "SECRETWORD" not in a["answer"] and "Zyxomab" not in a["answer"]
    s = c.post("/summary", headers=H, json={"patient_id": "1"}).json()
    assert s["doc_count"] == 2 and "SECRETWORD" not in s["summary"]
    assert {x["doc_id"] for x in s["sources"]} <= {"report-1", "consult-2"}
    q2 = c.post("/ask", headers=H, json={"patient_id": "1", "question": "SECRETWORD Zyxomab"}).json()
    # The offline stub echoes the question, so check patient 2's record text and sources, not the query word.
    assert "Patient two has" not in q2["answer"] and all(x["doc_id"] != "report-9" for x in q2["sources"])

def test_reingest_is_idempotent():
    ingest("3", "report-5", "Old", "2026-01-01", "first version text")
    ingest("3", "report-5", "New", "2026-01-02", "second version text")
    assert c.post("/summary", headers=H, json={"patient_id": "3"}).json()["doc_count"] == 1

def test_bad_inputs():
    assert c.post("/ask", headers=H, json={"patient_id": "1", "question": "x" * 500}).status_code == 422
    r = c.post("/ingest/file", headers=H, data=dict(patient_id="1", doc_id="d", title="t", doc_date="2026-01-01"),
               files={"file": ("a.txt", b"hello", "text/plain")})
    assert r.status_code == 422

def test_context_budget_enforced():
    from config import settings
    from rag import pipeline
    docs = [{"source_id": f"S{i}", "title": "t", "date": "d", "type": "x", "doc_id": str(i), "chunks": [(0, "word " * 5000)]} for i in range(5)]
    assert len(pipeline._context(docs)) < settings.max_context_chars + 1200
