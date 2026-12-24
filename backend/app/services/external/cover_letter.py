"""
ResumeIQ — Cover letter generation (external LLM only)

The cover letter is generated from the resume and job description by an
external LLM. No local template or deterministic filler is used.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from .provider import ChatRequest, ProviderUnavailableError, chat_completion
from .schemas import extract_json

logger = logging.getLogger("resumeiq.external.cover_letter")

MAX_RESUME_CHARS = 12000
MAX_JD_CHARS = 8000

SYSTEM_PROMPT = (
    "You write concise, specific cover letters from a resume and job description. "
    "You never invent employers, metrics, or experience. Return JSON matching the schema exactly."
)

USER_PROMPT = """Write a cover letter for this candidate applying to this job.

RULES:
- Length: 150-250 words.
- Reference specific requirements from the job description and specific evidence from the resume.
- Do not invent employers, degrees, metrics, or accomplishments.
- Do not include placeholders like [Company] — use the actual company if provided, otherwise write generically.
- Return JSON: {{"cover_letter": "<full letter text>", "key_points": ["<3-5 short bullets>"]}}

RESUME TEXT:
{resume_text}

JOB DESCRIPTION:
{jd_text}

COMPANY (if provided):
{company}"""


def generate_cover_letter(
    resume_text: str,
    jd_text: str,
    parsed_json: Optional[Dict[str, Any]] = None,
    company: Optional[str] = None,
) -> Dict[str, Any]:
    if not resume_text or not resume_text.strip():
        raise ProviderUnavailableError("Resume text is empty.")
    if not jd_text or not jd_text.strip():
        raise ProviderUnavailableError("Job description text is empty.")

    prompt = USER_PROMPT.format(
        resume_text=resume_text[:MAX_RESUME_CHARS],
        jd_text=jd_text[:MAX_JD_CHARS],
        company=(company or "the company"),
    )
    result = chat_completion(
        ChatRequest(
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ],
            max_tokens=1800,
            temperature=0.5,
            response_format={"type": "json_object"},
        )
    )
    try:
        raw = extract_json(result.content)
    except ValueError:
        raise ProviderUnavailableError(
            "AI provider returned a response that was not valid JSON — retry later or add your own free key."
        )
    if not isinstance(raw, dict) or not str(raw.get("cover_letter") or "").strip():
        raise ProviderUnavailableError("AI provider did not return a cover letter.")

    letter = str(raw["cover_letter"]).strip()
    key_points = [str(x) for x in (raw.get("key_points") or []) if str(x).strip()][:8]
    if len(letter.split()) < 80:
        raise ProviderUnavailableError("AI provider returned a cover letter that is too short to be useful.")

    return {
        "cover_letter": letter,
        "key_points": key_points,
        "provider": result.provider,
        "model": result.model,
        "latency_ms": result.latency_ms,
        "cached": result.cached,
    }