"""
ResumeIQ — Roast My Resume route (external LLM only, JSON)

The roast is produced by an external LLM and every critique must cite a
verbatim quote from the extracted resume text. Quotes that do not appear
verbatim are dropped. If no grounded critique survives, the endpoint returns
HTTP 503 — there is no local or hardcoded fallback.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..database import get_db, Resume, User
from ..middleware.auth import get_current_user
from ..services.external.roast import generate_roast
from ..services.external.provider import ProviderUnavailableError

logger = logging.getLogger("resumeiq.routes.roast")

router = APIRouter(prefix="", tags=["Roast"])


class RoastRequest(BaseModel):
    resumeId: str
    # Optional: restrict severity in the response. The server still ranks by
    # severity regardless; this is a client display hint only.
    severities: Optional[List[str]] = None


@router.post("/resumes/{resume_id}/roast", status_code=status.HTTP_200_OK)
@router.post("/v1/resumes/{resume_id}/roast", status_code=status.HTTP_200_OK)
def roast_resume(
    resume_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not resume:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found.")

    try:
        result = generate_roast(resume.rawText or "")
    except ProviderUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
            headers={"Retry-After": "30"},
        )

    return {
        "resumeId": resume.id,
        "items": result["items"],
        "count": result["count"],
        "rejected": result.get("rejected", []),
        "provider": result["provider"],
        "model": result["model"],
        "latencyMs": result["latency_ms"],
        "cached": result["cached"],
        "inputTokens": result.get("input_tokens"),
        "outputTokens": result.get("output_tokens"),
    }