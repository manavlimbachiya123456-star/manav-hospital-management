import hashlib
import math
import re

from google.genai import types

from config import settings
from models.errors import retry_call
from models.llm import client

BATCH = 50


def _normalize(vec: list[float]) -> list[float]:
    # Gemini only returns unit-length vectors at full size; we truncate to embed_dim, so renormalise.
    n = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [x / n for x in vec]


def _fake(text: str, dim: int = 256) -> list[float]:
    vec = [0.0] * dim
    for tok in re.findall(r"\w+", text.lower()):
        vec[int(hashlib.md5(tok.encode()).hexdigest(), 16) % dim] += 1.0
    return _normalize(vec)


def _embed(texts: list[str], task: str) -> list[list[float]]:
    if settings.fake:
        return [_fake(t) for t in texts]
    out: list[list[float]] = []
    cfg = types.EmbedContentConfig(task_type=task, output_dimensionality=settings.embed_dim)
    for i in range(0, len(texts), BATCH):
        batch = texts[i:i + BATCH]
        res = retry_call(lambda b=batch: client().models.embed_content(model=settings.embed_model, contents=b, config=cfg))
        out.extend(_normalize(list(e.values)) for e in res.embeddings)
    return out


def embed_documents(texts: list[str]) -> list[list[float]]:
    return _embed(texts, "RETRIEVAL_DOCUMENT")


def embed_query(text: str) -> list[float]:
    return _embed([text], "RETRIEVAL_QUERY")[0]
