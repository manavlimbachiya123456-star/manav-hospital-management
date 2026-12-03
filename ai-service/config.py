import os

from dotenv import load_dotenv

load_dotenv()


def _int(name: str, default: int) -> int:
    try:
        return int(os.getenv(name, default))
    except ValueError:
        return default


class Settings:
    gemini_api_key = os.getenv("GEMINI_API_KEY", "")
    gemini_model = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    embed_model = os.getenv("GEMINI_EMBED_MODEL", "gemini-embedding-001")
    embed_dim = _int("EMBED_DIM", 768)
    service_key = os.getenv("AI_SERVICE_KEY", "")
    chroma_path = os.getenv("CHROMA_PATH", os.path.join(os.path.dirname(__file__), "chroma_data"))

    # Token / cost controls: everything sent to or received from Gemini is capped.
    max_output_tokens = _int("MAX_OUTPUT_TOKENS", 800)
    max_context_chars = _int("MAX_CONTEXT_CHARS", 12000)  # roughly 3,000 tokens of patient records per request
    top_k = _int("RETRIEVAL_TOP_K", 8)
    max_chunks_per_doc = _int("MAX_CHUNKS_PER_DOC", 3)
    chunk_chars = _int("CHUNK_CHARS", 1200)
    chunk_overlap = _int("CHUNK_OVERLAP", 150)
    max_pages = _int("MAX_PDF_PAGES", 30)
    max_file_bytes = _int("MAX_FILE_MB", 15) * 1024 * 1024

    # AI_FAKE=1 runs the whole pipeline offline with a hash embedder and a stub LLM (for tests only).
    fake = os.getenv("AI_FAKE") == "1"


settings = Settings()
