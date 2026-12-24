"""
ResumeIQ — Improve My Resume (external LLM only + anti-fabrication guards)

The model may only propose edits whose original_text appears in the resume and
whose suggested_text introduces no numeric claim absent from the original.
Where the model believes a metric is needed but the resume does not contain
one, it MUST use the literal placeholder [ADD REAL METRIC] and explain what
real number to supply. Accepted edits are applied by the route to produce a
versioned revision.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from .provider import ChatRequest, ProviderUnavailableError, chat_completion
from .schemas import build_improve_response

logger = logging.getLogger("resumeiq.external.improve")

MAX_RESUME_CHARS = 12000
MAX_SUGGESTIONS = 8

SYSTEM_PROMPT = (
    "You are an expert resume writer and career coach. You produce precise, "
    "surgical edits to a candidate's resume. You never invent employers, "
    "degrees, tools, numbers, or accomplishments. Return JSON matching the "
    "required schema exactly."
)

USER_PROMPT = """You are reviewing a candidate's resume and proposing a small set of concrete edits.

CRITICAL INTEGRITY RULES (strictly enforced server-side):
1. original_text MUST be copied character-for-character from the RESUME TEXT below (including any bullet marker if the bullet is part of the line). It must appear verbatim in the resume.
2. suggested_text may reword, restructure, or sharpen the original, but it MUST NOT introduce any new number, percentage, currency amount, time duration, or scale that is not already present in the original_text. If a bullet lacks a metric and the candidate should add one, include the literal placeholder [ADD REAL METRIC] (exact text, in square brackets) in suggested_text and say in reason what real number the candidate must supply. Do not invent a number.
3. Do not change facts that are not being edited. Do not add new employers, titles, dates, or tools.
4. type must be one of: wording, structure, impact, keyword.
5. confidence is a float between 0 and 1.
6. Return 4-8 edits, ordered by expected impact.

RESUME TEXT (extracted, capped at 12,000 characters):
{resume_text}

RESPONSE FORMAT — return ONLY a JSON object with this shape:
{{"edits": [
  {{
    "section": "<section name, e.g. Experience, Summary, Skills>",
    "original_text": "<verbatim text from the resume>",
    "suggested_text": "<the replacement text; use [ADD REAL METRIC] if no real number exists>",
    "reason": "<why this edit helps>",
    "type": "wording|structure|impact|keyword",
    "confidence": 0.0-1.0
  }}
]}}"""


def _build_chat_request(resume_text: str) -> ChatRequest:
    prompt = USER_PROMPT.format(resume_text=resume_text[:MAX_RESUME_CHARS])
    return ChatRequest(
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        max_tokens=4000,
        temperature=0.3,
        response_format={"type": "json_object"},
    )


def generate_improve_suggestions(resume_text: str) -> Dict[str, Any]:
    """
    Generate + validate improve edits.

    Returns:
      {edits: [...], rejections: [...], provider, model, latency_ms, cached, count}
    Raises ProviderUnavailableError (→ HTTP 503) if the provider fails or the
    response is unusable. Rejected edits are reported back to the UI (never
    silently applied).
    """
    if not resume_text or not resume_text.strip():
        raise ProviderUnavailableError("Resume text is empty — nothing to improve.")

    result = chat_completion(_build_chat_request(resume_text))
    logger.info("improve provider=%s model=%s latency_ms=%d cached=%s",
                result.provider, result.model, result.latency_ms, result.cached)

    try:
        raw = extract_json(result.content)
    except ValueError:
        raise ProviderUnavailableError(
            "AI provider returned a response that was not valid JSON — retry later or add your own free key."
        )

    items = raw.get("edits") if isinstance(raw, dict) else raw
    if not isinstance(items, list):
        raise ProviderUnavailableError("AI provider response did not contain an edits list.")

    accepted, rejections = build_improve_response(items, resume_text)
    if not accepted and not rejections:
        raise ProviderUnavailableError("AI provider returned no usable edits.")

    accepted.sort(key=lambda e: -float(e.get("confidence", 0.0)))
    accepted = accepted[:MAX_SUGGESTIONS]

    return {
        "edits": accepted,
        "rejections": rejections,
        "count": len(accepted),
        "provider": result.provider,
        "model": result.model,
        "latency_ms": result.latency_ms,
        "cached": result.cached,
        "input_tokens": result.input_tokens,
        "output_tokens": result.output_tokens,
    }