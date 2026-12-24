"""
ResumeIQ — Tailoring Engine (External LLM Only)

Suggests specific modifications to align candidate resume with a target job description:
keyword inclusions, section reordering, and bullet refinements using an external LLM.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from .provider import ChatRequest, ProviderUnavailableError, chat_completion
from .schemas import extract_json, enforce_improve_edit, _normalize_text

logger = logging.getLogger("resumeiq.external.tailor")

MAX_RESUME_CHARS = 12000
MAX_JD_CHARS = 8000

SYSTEM_PROMPT = (
    "You are a career coach. You tailor a resume to a job description. "
    "You never invent employers, metrics, or experience. "
    "Return JSON matching the required schema exactly."
)

USER_PROMPT = """Tailor this candidate's resume to this job description.
Identify missing keywords, suggest section reordering, and propose wording changes.

RULES:
- Do not invent experience, skills, metrics, or employers.
- Return JSON:
{{
  "suggestions": [
    {{"section": "<e.g., Summary, Experience>", "original": "<text>", "suggested": "<text>", "rationale": "<explanation>"}}
  ],
  "keywords_to_add": ["<keyword1>", "<keyword2>"],
  "sections_to_reorder": ["<section1>", "<section2>"],
  "summary": "<short report>"
}}

RESUME TEXT:
{resume_text}

JOB DESCRIPTION:
{jd_text}"""


def generate_tailored_resume(resume_text: str, jd_text: str, parsed_json: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    if not resume_text or not resume_text.strip():
        raise ProviderUnavailableError("Resume text is empty.")
    if not jd_text or not jd_text.strip():
        raise ProviderUnavailableError("Job description text is empty.")

    prompt = USER_PROMPT.format(
        resume_text=resume_text[:MAX_RESUME_CHARS],
        jd_text=jd_text[:MAX_JD_CHARS],
    )
    result = chat_completion(
        ChatRequest(
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": prompt},
            ],
            max_tokens=2500,
            temperature=0.4,
            response_format={"type": "json_object"},
        )
    )
    try:
        raw = extract_json(result.content)
    except ValueError:
        raise ProviderUnavailableError(
            "AI provider returned a response that was not valid JSON — retry later or add your own free key."
        )

    if not isinstance(raw, dict):
        raise ProviderUnavailableError("AI provider response was not a JSON object.")

    # Strict validation of each suggestion: original must appear verbatim
    # (whitespace-normalized) in resume_text, and suggested_text must pass the
    # numeric-claim guard with only "[ADD REAL METRIC]" allowed.
    accepted: list = []
    rejections: list = []
    haystack = _normalize_text(resume_text)
    for idx, item in enumerate(raw.get("suggestions") or [], start=1):
        if not isinstance(item, dict):
            rejections.append(f"suggestion #{idx}: not an object")
            continue
        original = str(item.get("original") or item.get("original_text") or "").strip()
        suggested = str(item.get("suggested") or item.get("suggested_text") or "").strip()
        section = str(item.get("section") or "General")
        rationale = str(item.get("rationale") or item.get("reason") or "").strip()
        if not original or not suggested:
            rejections.append(f"suggestion #{idx} ({section}): empty original or suggested text")
            continue
        if _normalize_text(original) not in haystack:
            rejections.append(f"suggestion #{idx} ({section}): original text not found verbatim in resume")
            continue
        problem = enforce_improve_edit(original, suggested)
        if problem:
            rejections.append(f"suggestion #{idx} ({section}): {problem}")
            continue
        accepted.append({
            "section": section,
            "original": original,
            "original_text": original,
            "suggested": suggested,
            "suggested_text": suggested,
            "rationale": rationale,
            "reason": rationale,
        })

    return {
        "suggestions": accepted,
        "keywords_to_add": raw.get("keywords_to_add", []),
        "sections_to_reorder": raw.get("sections_to_reorder", []),
        "summary": raw.get("summary", ""),
        "provider": result.provider,
        "model": result.model,
        "latency_ms": result.latency_ms,
        "cached": result.cached,
        "rejections": rejections,
    }
