from google import genai
from google.genai import types

from config import settings
from models.errors import AIUnavailable, retry_call

_client = None

OCR_PROMPT = (
    "Transcribe all the text in this medical document exactly as written. Keep dates, units and "
    "numeric values unchanged and write tables as plain text rows. Do not interpret, summarise or add anything."
)


def client() -> genai.Client:
    global _client
    if _client is None:
        if not settings.gemini_api_key:
            raise AIUnavailable("GEMINI_API_KEY is not set")
        _client = genai.Client(api_key=settings.gemini_api_key)
    return _client


def generate(prompt: str, system: str | None = None, max_tokens: int | None = None) -> str:
    """Single Gemini 2.5 Flash call. Thinking is switched off so the output budget is spent on the answer."""
    if settings.fake:
        return "[offline test mode] " + prompt[-300:]
    cfg = types.GenerateContentConfig(
        system_instruction=system,
        temperature=0.2,
        max_output_tokens=max_tokens or settings.max_output_tokens,
        thinking_config=types.ThinkingConfig(thinking_budget=0),
    )
    resp = retry_call(lambda: client().models.generate_content(model=settings.gemini_model, contents=prompt, config=cfg))
    return (resp.text or "").strip()


def ocr(data: bytes, mime: str) -> str:
    """OCR for scanned PDFs and photographed reports, using Gemini's vision input."""
    if settings.fake:
        return ""
    cfg = types.GenerateContentConfig(
        temperature=0.0,
        max_output_tokens=6000,
        thinking_config=types.ThinkingConfig(thinking_budget=0),
    )
    contents = [types.Part.from_bytes(data=data, mime_type=mime), OCR_PROMPT]
    resp = retry_call(lambda: client().models.generate_content(model=settings.gemini_model, contents=contents, config=cfg))
    return (resp.text or "").strip()
