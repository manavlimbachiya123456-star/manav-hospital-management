import io

from pypdf import PdfReader

from config import settings
from models import llm

PDF = "application/pdf"
ALLOWED = {PDF, "image/jpeg", "image/png"}
MIN_CHARS_PER_PAGE = 80  # below this a PDF is treated as scanned and sent to OCR


def extract_text(data: bytes, mime: str) -> tuple[str, bool]:
    """Returns (text, used_ocr). Digital PDFs use direct text extraction; scans and photos use Gemini OCR."""
    if mime not in ALLOWED:
        raise ValueError("Only PDF, JPG and PNG files are supported.")
    if len(data) > settings.max_file_bytes:
        raise ValueError("File is too large.")

    text = ""
    if mime == PDF:
        try:
            reader = PdfReader(io.BytesIO(data))
            pages = [(p.extract_text() or "").strip() for p in reader.pages[: settings.max_pages]]
        except Exception as e:  # noqa: BLE001
            raise ValueError("The PDF could not be read.") from e
        text = "\n\n".join(f"[Page {i + 1}]\n{t}" for i, t in enumerate(pages) if t)
        if pages and len(text) >= MIN_CHARS_PER_PAGE * len(pages):
            return text, False

    ocr_text = llm.ocr(data, mime)  # scanned PDF or image
    best = ocr_text if len(ocr_text) > len(text) else text
    if not best.strip():
        raise ValueError("No readable text was found in this document.")
    return best, bool(ocr_text)
