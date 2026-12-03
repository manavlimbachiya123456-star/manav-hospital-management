import re
from collections import defaultdict

from config import settings
from document_processing.chunking import chunk_text
from embeddings.gemini import embed_documents, embed_query
from models import llm
from rag import prompts, vectorstore


def ingest_text(patient_id: str, doc_id: str, title: str, doc_date: str, doc_type: str, text: str) -> dict:
    chunks = chunk_text(text)
    if not chunks:
        raise ValueError("The document has no text to index.")
    vectorstore.upsert_document(patient_id, doc_id, title, doc_date, doc_type, chunks, embed_documents(chunks))
    return {"doc_id": doc_id, "chunks": len(chunks)}


def _group(chunks: list[tuple[str, dict]]) -> list[dict]:
    """Groups chunks into documents ordered by date, so the model sees the timeline in order."""
    docs: dict[str, dict] = {}
    for text, m in chunks:
        d = docs.setdefault(m["doc_id"], {
            "doc_id": m["doc_id"], "title": m["title"], "date": m["doc_date"], "type": m["doc_type"], "chunks": [],
        })
        d["chunks"].append((m["chunk_index"], text))
    ordered = sorted(docs.values(), key=lambda d: (d["date"], d["doc_id"]))
    for i, d in enumerate(ordered, 1):
        d["source_id"] = f"S{i}"
        d["chunks"].sort()
    return ordered


def _context(docs: list[dict]) -> str:
    """Builds the prompt context inside a fixed character budget (the token limit), shared evenly per document."""
    per_doc = max(settings.max_context_chars // max(len(docs), 1), 400)
    parts = []
    for d in docs:
        body = "\n".join(t for _, t in d["chunks"])
        if len(body) > per_doc:
            body = body[:per_doc].rsplit(" ", 1)[0] + " …[truncated]"
        parts.append(f"[{d['source_id']}] {d['title']} (date: {d['date']}, type: {d['type']})\n{body}")
    return "\n\n".join(parts)


def _sources(docs: list[dict], answer: str) -> list[dict]:
    cited = set(re.findall(r"\[(S\d+)\]", answer))
    chosen = [d for d in docs if d["source_id"] in cited] or docs
    return [{"source_id": d["source_id"], "doc_id": d["doc_id"], "title": d["title"], "date": d["date"], "type": d["type"]}
            for d in chosen]


def summary(patient_id: str) -> dict:
    docs = _group(vectorstore.patient_chunks(patient_id))
    if not docs:
        return {"summary": "No previous reports or consultations are available for this patient yet.", "sources": [], "doc_count": 0}
    prompt = (
        prompts.documents_block(_context(docs)) + "\n\n" + prompts.SUMMARY_TASK.format(n=len(docs))
    )
    text = llm.generate(prompt, system=prompts.SYSTEM)
    return {"summary": text, "sources": _sources(docs, text), "doc_count": len(docs)}


def ask(patient_id: str, question: str) -> dict:
    hits = vectorstore.query(patient_id, embed_query(question), settings.top_k * 2)
    if not hits:
        return {"answer": "No previous reports or consultations are available for this patient yet.", "sources": []}
    # Take the best chunks but cap per document so one long report cannot crowd out the others.
    per_doc: dict[str, int] = defaultdict(int)
    picked = []
    for text, m in hits:
        if per_doc[m["doc_id"]] < settings.max_chunks_per_doc and len(picked) < settings.top_k:
            per_doc[m["doc_id"]] += 1
            picked.append((text, m))
    docs = _group(picked)
    prompt = prompts.documents_block(_context(docs)) + "\n\n" + prompts.ASK_TASK.format(question=question)
    text = llm.generate(prompt, system=prompts.SYSTEM, max_tokens=min(settings.max_output_tokens, 700))
    return {"answer": text, "sources": _sources(docs, text)}
