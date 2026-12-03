import logging
import time

log = logging.getLogger("ai-service")


class AIUnavailable(Exception):
    """Gemini (or the vector store) could not be reached or returned an error."""


def retry_call(fn, tries: int = 3, base_delay: float = 1.5):
    """Retries transient Gemini failures (rate limits, 5xx) with a short backoff."""
    last = None
    for attempt in range(tries):
        try:
            return fn()
        except Exception as e:  # noqa: BLE001 - SDK raises many exception types
            last = e
            log.warning("Gemini call failed (attempt %s/%s): %s", attempt + 1, tries, e)
            if attempt < tries - 1:
                time.sleep(base_delay * (2 ** attempt))
    raise AIUnavailable(str(last))
