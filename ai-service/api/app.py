import hmac
import logging

from fastapi import APIRouter, Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import JSONResponse

from config import settings
from document_processing.extract import extract_text
from models.errors import AIUnavailable
from models.schemas import AnswerResponse, AskRequest, IngestText, SummaryRequest, SummaryResponse
from rag import pipeline

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("ai-service")


def require_key(x_service_key: str = Header(default="")) -> None:
    """Only the Manav Hospital backend may call this service (shared secret)."""
    if not settings.service_key or not hmac.compare_digest(x_service_key, settings.service_key):
        raise HTTPException(status_code=401, detail="Unauthorized")


router = APIRouter(dependencies=[Depends(require_key)])


@router.post("/ingest/text")
def ingest_text(body: IngestText):
    return pipeline.ingest_text(body.patient_id, body.doc_id, body.title, body.doc_date, body.doc_type, body.text)


@router.post("/ingest/file")
def ingest_file(
    patient_id: str = Form(..., max_length=64), doc_id: str = Form(..., max_length=64), title: str = Form(..., max_length=200),
    doc_date: str = Form(..., max_length=10), doc_type: str = Form("report", max_length=40), file: UploadFile = File(...),
):
    data = file.file.read(settings.max_file_bytes + 1)
    text, used_ocr = extract_text(data, file.content_type or "")
    out = pipeline.ingest_text(patient_id, doc_id, title, doc_date, doc_type, text)
    return {**out, "ocr_used": used_ocr}


@router.post("/summary", response_model=SummaryResponse)
def summary(body: SummaryRequest):
    return pipeline.summary(body.patient_id)


@router.post("/ask", response_model=AnswerResponse)
def ask(body: AskRequest):
    return pipeline.ask(body.patient_id, body.question)


def create_app() -> FastAPI:
    if not settings.service_key and not settings.fake:
        raise RuntimeError("AI_SERVICE_KEY is not set. Copy .env.example to .env and set the same key as the backend.")
    app = FastAPI(title="Manav Hospital AI Service", docs_url=None, redoc_url=None)

    @app.get("/health")
    def health():
        return {"ok": True, "model": settings.gemini_model, "gemini_key_set": bool(settings.gemini_api_key) or settings.fake}

    @app.exception_handler(ValueError)
    async def bad_input(_: Request, e: ValueError):
        return JSONResponse(status_code=422, content={"detail": str(e)})

    @app.exception_handler(AIUnavailable)
    async def unavailable(_: Request, e: AIUnavailable):
        log.error("AI unavailable: %s", e)
        return JSONResponse(status_code=502, content={"detail": "AI provider unavailable"})

    @app.exception_handler(Exception)
    async def crash(_: Request, e: Exception):
        log.exception("Unhandled error")
        return JSONResponse(status_code=500, content={"detail": "Internal error"})

    app.include_router(router)
    return app
