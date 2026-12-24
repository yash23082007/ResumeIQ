"""
ResumeIQ — Improve My Resume routes (external LLM only)

POST /resumes/{resume_id}/improve           -> generate validated edits
POST /resumes/{resume_id}/improve/apply     -> apply accepted edits, new version
"""

from __future__ import annotations

import logging
import os
import uuid
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db, Resume, User
from ..middleware.auth import get_current_user
from ..services.external.improve import generate_improve_suggestions
from ..services.external.improve_apply import apply_edits
from ..services.external.provider import ProviderUnavailableError
from ..services.external.schemas import enforce_improve_edits

logger = logging.getLogger("resumeiq.routes.improve")

router = APIRouter(prefix="", tags=["Improve"])


class ApplyImproveRequest(BaseModel):
    edits: List[Dict[str, Any]] = Field(default_factory=list)


def _write_versioned_source(resume: Resume, improved_text: str) -> str:
    """
    Persist the improved text as a new versioned source file.

    The canonical source of truth for a version is a sanitized .txt file named
    by UUID; the original upload filename is stored only as metadata.
    """
    stored = f"{uuid.uuid4()}.txt"
    path = os.path.join(settings.UPLOAD_DIR, stored)
    with open(path, "w", encoding="utf-8") as f:
        f.write(improved_text)
    return stored


def _next_version(db: Session, base: Resume) -> int:
    group_id = base.versionGroupId or base.id
    count = (
        db.query(Resume)
        .filter(Resume.userId == base.userId, Resume.versionGroupId == group_id)
        .count()
    )
    return count + 1


@router.post("/resumes/{resume_id}/improve")
@router.post("/v1/resumes/{resume_id}/improve")
def improve_resume(
    resume_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not resume:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found.")

    try:
        result = generate_improve_suggestions(resume.rawText or "")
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
        "latencyMs": result["latency_ms"],
        "cached": result["cached"],
        "inputTokens": result.get("input_tokens"),
        "outputTokens": result.get("output_tokens"),
    }


@router.post("/resumes/{resume_id}/improve/apply", status_code=status.HTTP_201_CREATED)
@router.post("/v1/resumes/{resume_id}/improve/apply", status_code=status.HTTP_201_CREATED)
def apply_improve(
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
    # current resume text before anything is written.
    accepted, rejections = enforce_improve_edits(payload.edits, resume.rawText or "")
    if not accepted:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No acceptable edits. Every suggestion must be verbatim-anchored and must not introduce new numbers.",
            rejections=rejections,
        )

    result = apply_edits(resume.rawText or "", accepted)
    if result["unchanged"]:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="None of the supplied edits could be applied to the current resume text. "
                   "The resume may have been updated; regenerate suggestions.",
            missed=result["missed"],
        )

    # Persist a new versioned revision and commit before returning.
    new_file = _write_versioned_source(resume, result["new_text"])
    new_version = Resume(
        userId=resume.userId,
        fileName=resume.fileName,
        filePath=new_file,
        rawText=result["new_text"],
        parsedJson=resume.parsedJson,
        version=_next_version(db, resume),
        versionGroupId=resume.versionGroupId or resume.id,
        label=(resume.label or "") + " (improved)",
    )
    db.add(new_version)
    db.commit()
    db.refresh(new_version)

    return {
        "resumeId": new_version.id,
        "version": new_version.version,
        "versionGroupId": new_version.versionGroupId,
        "appliedCount": result["applied"],
        "missedCount": len(result["missed"]),
        "missed": result["missed"],
        "improvedText": result["new_text"],
        "provider": "external",
    }