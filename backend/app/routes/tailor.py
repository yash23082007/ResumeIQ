"""
ResumeIQ — Tailoring routes (external LLM only)

POST /tailor           -> full tailored application package
POST /v1/tailor        -> alias

Body: { resume_text: str, jd_text: str }

Returns the shape expected by TailorResults.jsx:
  tailored_resume {summary, keywordsToAdd (camelCase),
                   suggestions[{section, original, suggested, rationale}]}
  cover_letter
  ats_score
  ats_feedback
  interview_questions[{question, context, suggested_approach}]
Plus provider/model/latency/cached telemetry.

Every intelligent call goes to provider.chat_completion. On total provider
failure the route returns HTTP 503 with Retry-After: 30 — no local or
hardcoded fallback.
"""


import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, Field

from ..services.external.cover_letter import generate_cover_letter
from ..services.external.provider import ProviderUnavailableError, chat_completion
from ..services.external.tailor import generate_tailored_resume
from ..services.external.interview import generate_questions
from ..services.external.matching import role_match_score
from ..services.analysis.ats_checker import check_ats_compatibility
from ..services.parsing.section_extractor import extract_sections

logger = logging.getLogger("resumeiq.routes.tailor")

from ..limiter import limiter
from fastapi import Request, Response

router = APIRouter(prefix="", tags=["Tailor"])


class TailorRequest(BaseModel):
    resume_text: str = Field(..., min_length=1)
    jd_text: str = Field(..., min_length=1)


def _build_parsed(resume_text: str) -> Dict[str, Any]:
    sections = extract_sections(resume_text) or {}
    return {
        "sections": sections,
        "layout": {
            "hasMultiColumnTables": False,
            "hasImages": False,
            "pageCount": 1,
            "hasGhostText": False,
            "contactInHeaderFooter": False,
        },
        "wordCount": len(resume_text.split()),
    }


def _suggestion_item(edit: Dict[str, Any]) -> Dict[str, str]:
    return {
        "section": str(edit.get("section") or "General"),
        "original": str(edit.get("original_text") or edit.get("original") or ""),
        "suggested": str(edit.get("suggested_text") or edit.get("suggested") or ""),
        "rationale": str(edit.get("reason") or edit.get("rationale") or ""),
    }


@router.post("/v1/tailor", status_code=status.HTTP_200_OK)
@limiter.limit("10/minute")
def tailor_resume(request: Request, response: Response, payload: TailorRequest):
    resume_text = (payload.resume_text or "").strip()
    jd_text = (payload.jd_text or "").strip()
    if not resume_text:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Resume text is empty.")
    if not jd_text:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Job description text is empty.")

    try:
        tailored = generate_tailored_resume(resume_text, jd_text)
    except ProviderUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
            headers={"Retry-After": "30"},
        )

    parsed = _build_parsed(resume_text)

    # Cover letter — no silent fallback; provider failure propagates to 503.
    try:
        cover = generate_cover_letter(resume_text, jd_text, parsed)
    except ProviderUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
            headers={"Retry-After": "30"},
        )
    cover_letter = str(cover.get("cover_letter") or "").strip()

    # ATS score + feedback from deterministic checker.
    ats_result = check_ats_compatibility(parsed)
    ats_score = int(ats_result.get("score", 0))
    issues = ats_result.get("issues", []) or []
    if issues:
        ats_feedback = " ".join(str(it.get("message", "")) for it in issues if str(it.get("message", "")).strip())
    else:
        ats_feedback = "No structural ATS issues detected."

    # Matching summary as supplementary feedback (deterministic + external LLM).
    try:
        match = role_match_score(resume_text, jd_text)
    except ProviderUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
            headers={"Retry-After": "30"},
        )
    if match.get("summary"):
        ats_feedback = (ats_feedback + " " + str(match["summary"])).strip()

    # Interview questions — no silent fallback.
    try:
        questions = generate_questions(resume_text, jd_text)
    except ProviderUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
            headers={"Retry-After": "30"},
        )
    interview_questions: List[Dict[str, str]] = []
    for q in questions.get("questions", []):
        competency = str(q.get("competency") or "General")
        interview_questions.append({
            "question": str(q.get("question") or ""),
            "context": f"Assesses {competency.lower()} based on your resume and the target role.",
            "suggested_approach": "Draw on a specific example from your stated experience and tie it to the job description.",
        })

    return {
        "tailored_resume": {
            "summary": str(tailored.get("summary") or ""),
            "keywordsToAdd": [str(k) for k in (tailored.get("keywords_to_add") or [])],
            "suggestions": [_suggestion_item(s) for s in (tailored.get("suggestions") or [])],
        },
        "cover_letter": cover_letter,
        "ats_score": ats_score,
        "ats_feedback": ats_feedback,
        "interview_questions": interview_questions,
        "provider": tailored.get("provider"),
        "model": tailored.get("model"),
        "latencyMs": tailored.get("latency_ms"),
        "cached": tailored.get("cached"),
    }
