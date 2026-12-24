"""
ResumeIQ — Resume-to-JD matching (external LLM only)

The previous local TF-IDF matcher was removed: it was statistical text
overlap, not a decision, and the spec forbids presenting local heuristics as
AI. Matching is now an external structured judgment with an explicit
disclaimer that it is not a predictor of hiring outcomes.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, Optional

from .provider import ChatRequest, ProviderUnavailableError, chat_completion
from .schemas import extract_json

logger = logging.getLogger("resumeiq.external.matching")

MAX_RESUME_CHARS = 12000
MAX_JD_CHARS = 8000

SYSTEM_PROMPT = (
    "You assess how well a resume matches a specific job description. "
    "You do not predict hiring decisions. Return JSON matching the schema exactly."
)

USER_PROMPT = """Compare the candidate's resume to the job description.

Return a JSON object:
{{
  "overall_fit": <0-100 integer>,
  "score": {{
    "skills": <0-100 integer>,
    "experience": <0-100 integer>,
    "education": <0-100 integer>,
    "location_or_remote": <0-100 integer or null>
  }},
  "matched_requirements": ["<requirement from the JD that the resume evidence supports>"],
  "missing_requirements": ["<requirement from the JD the resume does not evidence>"],
  "summary": "<2-3 sentence explanation grounded in the provided text>"
}}

RULES:
- Base every claim only on the provided resume and job description text.
- Do not invent requirements, tools, or experience.
- Do not use the word "verified".

RESUME TEXT:
{resume_text}

JOB DESCRIPTION:
{jd_text}"""


def _build_request(resume_text: str, jd_text: str) -> ChatRequest:
    prompt = USER_PROMPT.format(
        resume_text=resume_text[:MAX_RESUME_CHARS],
        jd_text=jd_text[:MAX_JD_CHARS],
    )
    return ChatRequest(
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        max_tokens=1500,
        temperature=0.2,
        response_format={"type": "json_object"},
    )


def semantic_match_score(resume_text: str, jd_text: str) -> Dict[str, Any]:
    """Return an LLM-based fit assessment (not a hiring predictor)."""
    if not resume_text or not resume_text.strip():
        raise ProviderUnavailableError("Resume text is empty.")
    if not jd_text or not jd_text.strip():
        raise ProviderUnavailableError("Job description text is empty.")

    result = chat_completion(_build_request(resume_text, jd_text))
    try:
        raw = extract_json(result.content)
    except ValueError:
        raise ProviderUnavailableError(
            "AI provider returned a response that was not valid JSON — retry later or add your own free key."
        )
    if not isinstance(raw, dict):
        raise ProviderUnavailableError("AI provider response was not a JSON object.")

    try:
        score = raw.get("score") if isinstance(raw.get("score"), dict) else {}
        overall = raw.get("overall_fit")
        if not isinstance(overall, (int, float)):
            overall = 0
        overall = max(0, min(100, int(round(overall))))
        matched = [str(x) for x in (raw.get("matched_requirements") or []) if str(x).strip()][:20]
        missing = [str(x) for x in (raw.get("missing_requirements") or []) if str(x).strip()][:20]
        summary = str(raw.get("summary") or "")[:1500]
    except Exception:
        raise ProviderUnavailableError("AI provider response failed validation.")

    return {
        "overall_fit": overall,
        "score": {
            "skills": int(max(0, min(100, score.get("skills", 0)))),
            "experience": int(max(0, min(100, score.get("experience", 0)))),
            "education": int(max(0, min(100, score.get("education", 0)))),
            "location_or_remote": score.get("location_or_remote"),
        },
        "matched_requirements": matched,
        "missing_requirements": missing,
        "summary": summary,
        "provider": result.provider,
        "model": result.model,
        "latency_ms": result.latency_ms,
        "cached": result.cached,
        "disclaimer": "This is an automated text-fit assessment, not a hiring prediction or a guarantee of interview invitation.",
    }