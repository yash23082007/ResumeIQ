"""
ResumeIQ — Improve My Resume routes (verified suggestions)

POST /resumes/{resume_id}/improve           -> generate validated edits
POST /resumes/{resume_id}/improve/apply     -> apply accepted edits, new version
"""


import logging
import os
import uuid
from typing import Any, Dict, List

from fastapi import Body, APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..services.storage import save_version
from ..database import get_db, Resume, User
from ..middleware.auth import get_current_user
from ..services.external.improve import generate_improve_suggestions
from ..services.external.improve_apply import apply_edits
from ..services.external.provider import ProviderUnavailableError
from ..services.external.schemas import enforce_improve_edits

logger = logging.getLogger("resumeiq.routes.improve")

from ..limiter import limiter
from fastapi import Request, Response

router = APIRouter(prefix="", tags=["Improve"])


class ApplyImproveRequest(BaseModel):
    edits: List[Dict[str, Any]] = Field(min_length=1, max_length=20)


@router.post("/v1/resumes/{resume_id}/improve")
@limiter.limit("10/minute")
def improve_resume(request: Request, response: Response,
    resume_id: str,
    fresh: bool = Body(False, embed=True),
    jobDescription: str = Body("", embed=True, max_length=6000),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not resume:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found.")

    try:
        result = generate_improve_suggestions(resume.rawText or "", jobDescription, fresh=fresh)
    except ProviderUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
            headers={"Retry-After": "30"},
        )

    return {
        "resumeId": resume.id,
        "fileName": resume.fileName,
        "suggestions": result["edits"],
        "rejections": result.get("rejections", []),
        "count": result["count"],
        "provider": result["provider"],
        "model": result["model"],
        "latency_ms": result["latency_ms"],
        "cached": result["cached"],
        "inputTokens": result.get("input_tokens"),
        "outputTokens": result.get("output_tokens"),
    }


@router.post("/v1/resumes/{resume_id}/improve/apply", status_code=status.HTTP_201_CREATED)
@limiter.limit("10/minute")
def apply_improve(request: Request, response: Response,
    resume_id: str,
    payload: ApplyImproveRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not resume:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found.")

    if not payload.edits:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No edits supplied.",
        )

    # Re-run the numeric-claim guard on the client-supplied edits against the
    # current resume text before anything is written. Edits flagged
    # "userMetrics" carry numbers the account owner typed into metric fields;
    # those are the user's own claims (equivalent to manual corrections), so
    # the new-numeric-claim check is skipped for them only.
    clean_edits, metric_indexes = [], set()
    for i, raw in enumerate(payload.edits):
        edit = dict(raw)
        if edit.pop("userMetrics", False):
            metric_indexes.add(i)
        clean_edits.append(edit)
    accepted, rejections = enforce_improve_edits(
        clean_edits, resume.rawText or "", user_metric_indexes=metric_indexes)
    if rejections or not accepted:
        raise HTTPException(400, "Edits must be unique, non-overlapping, verbatim and free of new numeric claims.")
    text = apply_edits(resume.rawText, accepted)
    saved = save_version(db, user, text, resume)
    return {**saved, "resumeId": saved["id"], "appliedCount": len(accepted), "improvedText": text}
