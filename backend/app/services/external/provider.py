"""
ResumeIQ — External LLM Provider Layer (Free tiers only)

All "intelligence" in this application is delegated to an external OpenAI-compatible
Chat Completions HTTP API. There is deliberately NO local or hardcoded response
fallback: if every configured provider fails, callers receive a structured
ProviderUnavailableError which routes become HTTP 503 with a clear message.

Providers (in order):
  1. Groq            — free tier, OpenAI-compatible. Default model: openai/gpt-oss-20b
  2. OpenRouter      — free tier (:free suffix), OpenAI-compatible
  3. User key (BYOK) — optional provider passed per request by the caller

Environment variables (server-side only — never NEXT_PUBLIC_*):
  GROQ_API_KEY, GROQ_MODEL, OPENROUTER_API_KEY, OPENROUTER_MODEL,
  AI_PROVIDER_TIMEOUT_SECONDS, AI_CACHE_TTL_SECONDS, AI_CACHE_ENABLED
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import random
import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

import httpx

logger = logging.getLogger("resumeiq.external.provider")

DEFAULT_TIMEOUT_SECONDS = 30.0
CACHE_TTL_SECONDS = int(os.getenv("AI_CACHE_TTL_SECONDS", "86400"))
CACHE_ENABLED = os.getenv("AI_CACHE_ENABLED", "true").lower() not in ("0", "false", "no")

# In-memory SHA-256 input cache (per-process). TTL bounded; bounded size to
# prevent unbounded growth in long-lived workers.
_CACHE: Dict[str, tuple[float, str]] = {}
_CACHE_MAX_ENTRIES = 512

PROVIDER_GROQ = "groq"
PROVIDER_OPENROUTER = "openrouter"
PROVIDER_BYOK = "byok"


class ProviderUnavailableError(RuntimeError):
    """Raised when every configured provider fails. Must map to HTTP 503."""

    def __init__(self, detail: str = "AI provider unavailable — retry later or add your own free key"):
        super().__init__(detail)
        self.detail = detail


class ProviderError(RuntimeError):
    """Raised when a provider responds but the request is rejected (bad key, quota, etc.)."""


@dataclass
class ProviderResult:
    content: str
    provider: str
    model: str
    latency_ms: int
    input_tokens: Optional[int] = None
    output_tokens: Optional[int] = None
    cached: bool = False


@dataclass
class ChatRequest:
    messages: List[Dict[str, str]]
    max_tokens: int = 2000
    temperature: float = 0.3
    response_format: Optional[Dict[str, Any]] = None
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    model: Optional[str] = None
    provider: Optional[str] = None


def _sha256(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _cache_key(payload: Dict[str, Any]) -> str:
    return _sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False))


def _cache_get(key: str) -> Optional[str]:
    if not CACHE_ENABLED:
        return None
    entry = _CACHE.get(key)
    if not entry:
        return None
    expires_at, value = entry
    if time.time() >= expires_at:
        _CACHE.pop(key, None)
        return None
    return value


def _cache_set(key: str, value: str) -> None:
    if not CACHE_ENABLED:
        return
    if len(_CACHE) >= _CACHE_MAX_ENTRIES:
        # Evict oldest entries.
        oldest = sorted(_CACHE.items(), key=lambda kv: kv[1][0])[: len(_CACHE) - _CACHE_MAX_ENTRIES + 1]
        for old_key, _ in oldest:
            _CACHE.pop(old_key, None)
    _CACHE[key] = (time.time() + CACHE_TTL_SECONDS, value)


def _get_api_key(provider: str, override: Optional[str]) -> Optional[str]:
    if override:
        return override
    if provider == PROVIDER_GROQ:
        return os.getenv("GROQ_API_KEY") or None
    if provider == PROVIDER_OPENROUTER:
        return os.getenv("OPENROUTER_API_KEY") or None
    if provider == PROVIDER_BYOK:
        # BYOK keys are supplied per-request via the API; see provider config.
        return None
    return None


def _default_model(provider: str) -> str:
    if provider == PROVIDER_GROQ:
        return os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")
    if provider == PROVIDER_OPENROUTER:
        return os.getenv("OPENROUTER_MODEL", "openrouter/free")
    return os.getenv("BYOK_MODEL", "openai/gpt-oss-20b")


def _endpoint(provider: str) -> str:
    if provider == PROVIDER_GROQ:
        return os.getenv("GROQ_BASE_URL", "https://api.groq.com/openai/v1/chat/completions")
    if provider == PROVIDER_OPENROUTER:
        return os.getenv("OPENROUTER_BASE_URL", "https://openrouter.ai/api/v1/chat/completions")
    # BYOK: base_url must be supplied by the caller.
    return ""


def _provider_order(preferred: Optional[str]) -> List[str]:
    if preferred == PROVIDER_BYOK:
        return [PROVIDER_BYOK]
    order = [PROVIDER_GROQ, PROVIDER_OPENROUTER]
    if preferred and preferred in order:
        # Respect the caller's preference first, then the normal fallback.
        order.remove(preferred)
        order.insert(0, preferred)
    return order


def _build_messages(request: ChatRequest) -> List[Dict[str, str]]:
    return list(request.messages)


def _chat_once(
    provider: str,
    model: str,
    api_key: str,
    endpoint: str,
    request: ChatRequest,
    timeout_seconds: float,
    max_retries: int = 2,
) -> ProviderResult:
    """Single provider attempt with 429/5xx backoff and explicit timeouts."""
    body: Dict[str, Any] = {
        "model": model,
        "messages": _build_messages(request),
        "max_tokens": request.max_tokens,
        "temperature": request.temperature,
    }
    if request.response_format:
        body["response_format"] = request.response_format

    last_error: Optional[str] = None
    for attempt in range(max_retries + 1):
        started = time.perf_counter()
        try:
            with httpx.Client(timeout=timeout_seconds) as client:
                resp = client.post(
                    endpoint,
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                        "HTTP-Referer": os.getenv("OPENROUTER_SITE_URL", "https://resumeiq.app"),
                        "X-Title": os.getenv("OPENROUTER_APP_NAME", "ResumeIQ"),
                    },
                    json=body,
                )
        except httpx.TimeoutException as exc:
            last_error = f"timeout after {timeout_seconds}s"
            logger.warning("provider=%s attempt=%d timed out", provider, attempt)
        except httpx.HTTPError as exc:
            last_error = f"transport error: {type(exc).__name__}"
            logger.warning("provider=%s attempt=%d transport error", provider, attempt)
        else:
            latency_ms = int((time.perf_counter() - started) * 1000)
            if resp.status_code == 200:
                try:
                    data = resp.json()
                    content = data["choices"][0]["message"]["content"]
                    if content is None:
                        # Some providers stream reasoning separately; treat as failure.
                        content = ""
                    usage = data.get("usage") or {}
                    return ProviderResult(
                        content=content,
                        provider=provider,
                        model=model,
                        latency_ms=latency_ms,
                        input_tokens=usage.get("prompt_tokens"),
                        output_tokens=usage.get("completion_tokens"),
                    )
                except Exception as exc:
                    last_error = f"malformed response: {exc}"
                    logger.warning("provider=%s malformed response", provider)
            elif resp.status_code == 429 or resp.status_code >= 500:
                retry_after = resp.headers.get("retry-after")
                if attempt < max_retries:
                    delay = float(retry_after) if (retry_after or "").isdigit() else (1.0 * (attempt + 1))
                    delay = min(delay, 8.0)
                    logger.warning("provider=%s HTTP %s, retrying in %.1fs", provider, resp.status_code, delay)
                    time.sleep(delay + random.uniform(0, 0.25))
                    last_error = f"HTTP {resp.status_code}"
                    continue
                last_error = f"HTTP {resp.status_code}"
            else:
                # 4xx (bad key, model not found, quota) — not retryable.
                try:
                    err = resp.json().get("error", {})
                    msg = err.get("message") if isinstance(err, dict) else resp.text[:200]
                except Exception:
                    msg = resp.text[:200]
                raise ProviderError(f"{provider} rejected request (HTTP {resp.status_code}): {msg}")
        if attempt < max_retries:
            time.sleep(min(1.0 * (attempt + 1), 6.0) + random.uniform(0, 0.25))

    raise ProviderError(f"{provider} failed after retries: {last_error}")


def chat_completion(
    request: ChatRequest,
    *,
    timeout_seconds: Optional[float] = None,
) -> ProviderResult:
    """
    Run a Chat Completions request against the best available provider.

    Returns a ProviderResult with provider/model/latency metadata, or raises
    ProviderUnavailableError if no provider can serve the request.
    """
    timeout = timeout_seconds or float(os.getenv("AI_PROVIDER_TIMEOUT_SECONDS", DEFAULT_TIMEOUT_SECONDS))
    key = _cache_key({
        "messages": request.messages,
        "max_tokens": request.max_tokens,
        "temperature": request.temperature,
        "response_format": request.response_format,
        "provider": request.provider,
    })
    cached = _cache_get(key)
    if cached is not None:
        try:
            payload = json.loads(cached)
        except Exception:
            payload = None
        if isinstance(payload, dict) and "content" in payload:
            return ProviderResult(
                content=payload["content"],
                provider=payload.get("provider", "cache"),
                model=payload.get("model", "cached"),
                latency_ms=0,
                cached=True,
            )

    providers = _provider_order(request.provider)
    errors: List[str] = []
    for provider in providers:
        if provider == PROVIDER_BYOK:
            if not request.api_key or not request.base_url:
                errors.append("byok: missing api_key/base_url")
                continue
            api_key = request.api_key
            endpoint = request.base_url
            model = request.model or os.getenv("BYOK_MODEL", "openai/gpt-oss-20b")
        else:
            api_key = _get_api_key(provider, None)
            if not api_key:
                errors.append(f"{provider}: no API key configured")
                continue
            endpoint = _endpoint(provider)
            model = request.model or _default_model(provider)

        if not endpoint:
            errors.append(f"{provider}: no endpoint configured")
            continue

        try:
            result = _chat_once(provider, model, api_key, endpoint, request, timeout)
            _cache_set(key, json.dumps({
                "content": result.content,
                "provider": result.provider,
                "model": result.model,
            }, ensure_ascii=False))
            return result
        except ProviderUnavailableError:
            raise
        except ProviderError as exc:
            errors.append(str(exc))
            logger.warning("provider=%s unavailable: %s", provider, exc)

    raise ProviderUnavailableError(
        "AI provider unavailable — retry later or add your own free key "
        f"({len(errors)} provider(s) attempted)"
    )