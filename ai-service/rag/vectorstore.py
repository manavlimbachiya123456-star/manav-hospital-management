import threading

import chromadb

from config import settings

_lock = threading.Lock()
_col = None


def collection():
    global _col
    if _col is None:
        db = chromadb.PersistentClient(path=settings.chroma_path)
        _col = db.get_or_create_collection("patient_documents", metadata={"hnsw:space": "cosine"})
    return _col


def upsert_document(patient_id: str, doc_id: str, title: str, doc_date: str, doc_type: str,
                    chunks: list[str], embeddings: list[list[float]]) -> None:
    """Replaces any earlier version of the same document, so re-indexing is idempotent."""
    col = collection()
    meta = {"patient_id": patient_id, "doc_id": doc_id, "title": title, "doc_date": doc_date, "doc_type": doc_type}
    with _lock:
        col.delete(where={"$and": [{"patient_id": patient_id}, {"doc_id": doc_id}]})
        col.add(
            ids=[f"{patient_id}:{doc_id}:{i}" for i in range(len(chunks))],
            documents=chunks,
            embeddings=embeddings,
            metadatas=[{**meta, "chunk_index": i} for i in range(len(chunks))],
        )


# Every read is filtered by patient_id at the database level: retrieval can never cross patients.
def patient_chunks(patient_id: str) -> list[tuple[str, dict]]:
    res = collection().get(where={"patient_id": patient_id}, include=["documents", "metadatas"])
    return list(zip(res["documents"], res["metadatas"]))


def query(patient_id: str, embedding: list[float], n: int) -> list[tuple[str, dict]]:
    res = collection().query(
        query_embeddings=[embedding], n_results=n, where={"patient_id": patient_id}, include=["documents", "metadatas"],
    )
    return list(zip(res["documents"][0], res["metadatas"][0]))
