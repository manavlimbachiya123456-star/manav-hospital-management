import re

from config import settings


def _split_long(paragraph: str, size: int) -> list[str]:
    parts, cur = [], ""
    for sent in re.split(r"(?<=[.!?])\s+", paragraph):
        while len(sent) > size:  # a single run-on line: hard split
            parts.append(sent[:size])
            sent = sent[size:]
        if len(cur) + len(sent) + 1 > size and cur:
            parts.append(cur)
            cur = sent
        else:
            cur = f"{cur} {sent}".strip()
    if cur:
        parts.append(cur)
    return parts


def chunk_text(text: str, size: int | None = None, overlap: int | None = None) -> list[str]:
    """Paragraph-aware chunks of ~size characters with a small overlap so facts are not cut in half."""
    size = size or settings.chunk_chars
    overlap = settings.chunk_overlap if overlap is None else overlap
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    pieces: list[str] = []
    for p in paragraphs:
        pieces.extend(_split_long(p, size) if len(p) > size else [p])

    chunks, cur = [], ""
    for piece in pieces:
        if cur and len(cur) + len(piece) + 2 > size:
            chunks.append(cur)
            tail = cur[-overlap:] if overlap else ""
            cur = f"{tail}\n{piece}".strip() if tail else piece
        else:
            cur = f"{cur}\n\n{piece}".strip() if cur else piece
    if cur:
        chunks.append(cur)
    return chunks
