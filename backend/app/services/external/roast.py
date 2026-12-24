"""
ResumeIQ — Roast My Resume (external LLM only, strict JSON + quote grounding)

Every critique must cite a verbatim quote from the deterministically extracted
resume text. Items whose quote is not found are dropped server-side. If the
provider returns no grounded items, the caller gets HTTP 503 — there is no
local or cached roast fallback.
"""

from __future__ import annotations

import json
import logging
from typing import Any, Dict, List, Optional

from ...config import settings
from .provider import ChatRequest, ProviderUnavailableError, chat_completion
from .schemas import build_roast_response, extract_json

logger = logging.getLogger("resumeiq.external.roast")

MAX_RESUME_CHARS = 12000

SYSTEM_PROMPT = (
    "You are a blunt, witty tech recruiter giving a 'roast' of a resume. "
    "You critique only what is written in the provided resume text. "
    "Do not invent employers, metrics, tools, or facts. "
    "Return JSON matching the required schema exactly."
)

USER_PROMPT = """You are reviewing a candidate's resume and must produce a ranked list of concrete, actionable critiques.

RULES (strictly enforced):
1. resume_quote MUST be copied character-for-character from the RESUME TEXT below. Do not paraphrase, summarize, reword, correct, or shorten it. It must appear verbatim in the resume (case-sensitive match after whitespace normalization). If you cannot quote something exactly, do not include that critique.
2. Every critique must point to specific evidence in the resume. Do not invent employers, degrees, tools, numbers, or accomplishments.
3. Do not give advice that requires facts not present in the resume. Suggested fixes must be generic/actionable guidance, not fabricated achievements.
4. Severity must be one of: critical, high, medium, low.
5. Return 6-10 items, most important first.

RESUME TEXT (extracted, capped at 12,000 characters):
{resume_text}

RESPONSE FORMAT — return ONLY a JSON object with this shape:
{{"items": [
  {{
    "category": "<short category label, e.g. 'Impact / metrics'>",
    "severity": "critical|high|medium|low",
    "title": "<one-line critique title>",
    "critique": "<2-4 sentence explanation of the problem>",
    "resume_quote": "<verbatim quote from the resume>",
    "why_it_hurts": "<how this hurts the candidate in screening/interview terms>",
    "suggested_fix": "<concrete rewrite guidance the candidate can apply>"
  }}
]}}"""


def _build_chat_request(resume_text: str) -> ChatRequest:
    truncated = resume_text[:MAX_RESUME_CHARS]
    prompt = USER_PROMPT.format(resume_text=truncated)
    return ChatRequest(
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        max_tokens=4000,
        temperature=0.4,
        response_format={"type": "json_object"},
    )


def generate_roast(resume_text: str) -> Dict[str, Any]:
    """
    Generate a grounded roast. Returns:
      {items: [...], count, rejected, provider, model, latency_ms, cached}
    Raises ProviderUnavailableError (→ HTTP 503) when the provider fails or
    no critique survives quote grounding.
    """
    if not resume_text or not resume_text.strip():
        raise ProviderUnavailableError("Resume text is empty — nothing to roast.")

    result = chat_completion(_build_chat_request(resume_text))
    logger.info("roast provider=%s model=%s latency_ms=%d cached=%s",
                result.provider, result.model, result.latency_ms, result.cached)

    try:
        raw = extract_json(result.content)
    except ValueError:
        raise ProviderUnavailableError(
            "AI provider returned a response that was not valid JSON — retry later or add your own free key."
        )

    if isinstance(raw, dict):
        items = raw.get("items")
    else:
        items = raw
    if not isinstance(items, list):
        raise ProviderUnavailableError("AI provider response did not contain a items list.")

    grounded = build_roast_response(items, resume_text)
    if not grounded["items"]:
        raise ProviderUnavailableError(
            "AI provider returned critiques but none contained a verifiable verbatim quote — "
            "retry later or add your own free key."
        )

    grounded.update({
        "provider": result.provider,
        "model": result.model,
        "latency_ms": result.latency_ms,
        "cached": result.cached,
        "input_tokens": result.input_tokens,
        "output_tokens": result.output_tokens,
    })
    return grounded