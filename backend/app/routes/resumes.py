"""
ResumeIQ — Resume Management & Analysis Routes (FastAPI)
Upload (PDF, DOCX, TXT), List, Version History, Analysis Dispatch, Heatmap, ATS Sim, Interview Qs, Tailoring.
"""

import os
import uuid
from typing import Optional, List
from fastapi import (
    APIRouter, Depends, HTTPException, UploadFile, File, Form,
    BackgroundTasks, status
)
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from ..config import settings
from ..database import get_db, User, Resume, JobDescription, Analysis
from ..middleware.auth import get_current_user, get_current_user_optional
from ..services.parsing.parser import parse_resume_bytes
from ..services.storage import save_version, store
from starlette.concurrency import run_in_threadpool
from pydantic import Field
from ..services.analysis.heatmap import build_heatmap
from ..services.analysis.ats_checker import simulate_ats
from ..services.external.pow_verifier import verify_proof_of_work
from ..services.external.interview import generate_questions, generate_feedback
from ..services.external.matching import role_match_score
from ..services.external.cover_letter import generate_cover_letter
from ..services.external.tailor import generate_tailored_resume
from ..services.scoring.score_engine import run_analysis_job

from ..limiter import limiter
from fastapi import Request, Response

router = APIRouter(prefix="", tags=["Resumes"])

class AnalyzeRequest(BaseModel):
    jobDescriptionId: Optional[str] = None

@router.post("/v1/resumes", status_code=status.HTTP_201_CREATED)
@limiter.limit("10/minute")
async def upload_resume(request: Request, response: Response,
    file: UploadFile = File(...),
    label: Optional[str] = Form(None),
    parentResumeId: Optional[str] = Form(None),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    if not file or not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No file uploaded. Please attach a PDF, DOCX, or TXT document."
        )

    ext = os.path.splitext(file.filename)[1].lower()
    if ext not in [".pdf", ".docx", ".txt"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type: {ext}. Only PDF, DOCX, and TXT are supported."
        )

    parent = None
    if parentResumeId:
        parent = db.query(Resume).filter_by(id=parentResumeId, userId=user.id).first()
        if not parent:
            raise HTTPException(404, "Resume not found.")
    content = bytearray()
    while chunk := await file.read(65536):
        if len(content) + len(chunk) > 10 * 1024**2:
            raise HTTPException(413, "File exceeds 10 MB.")
        content.extend(chunk)
    try:
        parsed = await run_in_threadpool(parse_resume_bytes, bytes(content), file.filename)
    except Exception:
        raise HTTPException(400, "Upload a valid PDF, DOCX or UTF-8 text resume with readable text.")
    return save_version(db, user, parsed["rawText"], parent, file.filename, label, parsed["structured"])


class Correction(BaseModel):
    rawText: str = Field(min_length=1, max_length=12000)


@router.post("/v1/resumes/{resume_id}/corrections", status_code=201)
def correct(resume_id: str, payload: Correction, user: User = Depends(get_current_user),
            db: Session = Depends(get_db)):
    parent = db.query(Resume).filter_by(id=resume_id, userId=user.id).first()
    if not parent:
        raise HTTPException(404, "Resume not found.")
    return save_version(db, user, payload.rawText, parent)


@router.get("/v1/resumes")
def list_resumes(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    resumes = db.query(Resume).filter(Resume.userId == user.id).order_by(Resume.createdAt.desc()).all()
    results = []

    for r in resumes:
        latest_analysis = (
            db.query(Analysis)
            .filter(Analysis.resumeId == r.id)
            .order_by(Analysis.createdAt.desc())
            .first()
        )

        results.append({
            "id": r.id,
            "isDefault": (user.privacySettings or {}).get("defaultResumeId") == r.id,
            "fileName": r.fileName,
            "version": r.version,
            "versionGroupId": r.versionGroupId,
            "label": r.label,
            "createdAt": r.createdAt.isoformat() if r.createdAt else None,
            "latestScore": latest_analysis.overallScore if latest_analysis else None,
            "latestStatus": latest_analysis.status if latest_analysis else None,
            "subScores": latest_analysis.subScores if latest_analysis else None,
            "latestAnalysis": {
                "id": latest_analysis.id,
                "status": latest_analysis.status,
                "score": latest_analysis.overallScore,
                "subScores": latest_analysis.subScores,
            } if latest_analysis else None,
            "analyses": [
                {
                    "id": a.id,
                    "overallScore": a.overallScore,
                    "subScores": a.subScores,
                    "status": a.status,
                    "createdAt": a.createdAt.isoformat() if a.createdAt else None
                }
                for a in r.analyses
            ] if r.analyses else []
        })

    return results

@router.get("/v1/resumes/{resume_id}")
def get_resume(
    resume_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not resume:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found.")

    analyses = (
        db.query(Analysis)
        .filter(Analysis.resumeId == resume.id)
        .order_by(Analysis.createdAt.desc())
        .all()
    )

    return {
        "id": resume.id,
        "fileName": resume.fileName,
        "rawText": resume.rawText,
        "parsedJson": resume.parsedJson,
        "version": resume.version,
        "versionGroupId": resume.versionGroupId,
        "label": resume.label,
        "createdAt": resume.createdAt.isoformat() if resume.createdAt else None,
        "analyses": [
            {
                "id": a.id,
                "overallScore": a.overallScore,
                "subScores": a.subScores,
                "status": a.status,
                "findings": a.findings,
                "createdAt": a.createdAt.isoformat() if a.createdAt else None
            }
            for a in analyses
        ]
    }

class RenameRequest(BaseModel):
    name: str = Field(min_length=1, max_length=255)


def owned_resume(db, user, resume_id):
    resume = db.query(Resume).filter_by(id=resume_id, userId=user.id).first()
    if not resume:
        raise HTTPException(404, "Resume not found.")
    return resume


@router.patch("/v1/resumes/{resume_id}")
def rename_resume(resume_id: str, payload: RenameRequest, user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    resume = owned_resume(db, user, resume_id)
    name = payload.name.strip()
    if not name or any(c in "/\\" or not c.isprintable() for c in name):
        raise HTTPException(400, "Use a filename without slashes or control characters.")
    resume.fileName = resume.label = name
    db.commit()
    return {"id": resume.id, "fileName": name}


@router.post("/v1/resumes/{resume_id}/duplicate", status_code=201)
def duplicate_resume(resume_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    resume = owned_resume(db, user, resume_id)
    return save_version(db, user, resume.rawText, filename="Copy of " + resume.fileName,
                        parsed=resume.parsedJson)


@router.post("/v1/resumes/{resume_id}/default")
def default_resume(resume_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    resume = owned_resume(db, user, resume_id)
    user.privacySettings = {**(user.privacySettings or {}), "defaultResumeId": resume.id}
    db.commit()
    return {"id": resume.id, "isDefault": True}


@router.delete("/v1/resumes/{resume_id}")
def delete_resume(
    resume_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not resume:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found.")

    if (user.privacySettings or {}).get("defaultResumeId") == resume.id:
        user.privacySettings = {**user.privacySettings, "defaultResumeId": None}
    store().delete(resume.filePath)
    db.delete(resume)
    db.commit()

    return {"message": "Resume deleted successfully", "id": resume_id}

@router.get("/v1/resumes/{resume_id}/versions")
def get_resume_versions(
    resume_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    current = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not current:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found.")

    group_id = current.versionGroupId or current.id
    versions = (
        db.query(Resume)
        .filter(Resume.userId == user.id, Resume.versionGroupId == group_id)
        .order_by(Resume.version.desc())
        .all()
    )

    results = []
    for v in versions:
        latest = (
            db.query(Analysis)
            .filter(Analysis.resumeId == v.id)
            .order_by(Analysis.createdAt.desc())
            .first()
        )
        results.append({
            "id": v.id,
            "isDefault": (user.privacySettings or {}).get("defaultResumeId") == v.id,
            "version": v.version,
            "versionGroupId": v.versionGroupId,
            "label": v.label,
            "fileName": v.fileName,
            "createdAt": v.createdAt.isoformat() if v.createdAt else None,
            "latestScore": latest.overallScore if latest else None,
            "subScores": latest.subScores if latest else None,
        })

    return results

@router.post("/v1/resumes/{resume_id}/analyze", status_code=status.HTTP_202_ACCEPTED)
def analyze_resume(
    resume_id: str,
    payload: AnalyzeRequest,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not resume:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found or unauthorized.")

    jd_id = payload.jobDescriptionId
    if jd_id:
        jd = db.query(JobDescription).filter(JobDescription.id == jd_id, JobDescription.userId == user.id).first()
        if not jd:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Unauthorized: Specified Job Description does not exist or does not belong to you."
            )

    analysis = Analysis(
        resumeId=resume.id,
        jobDescriptionId=jd_id,
        status="queued"
    )
    db.add(analysis)
    db.commit()
    db.refresh(analysis)

    # Run analysis in background or synchronously
    background_tasks.add_task(run_analysis_job, analysis.id, resume.id, jd_id, user.id)

    return {
        "analysisId": analysis.id,
        "status": "queued",
        "message": "Analysis initiated. Poll GET /api/v1/analyses/{id} for results.",
    }

@router.get("/v1/resumes/{resume_id}/heatmap")
def get_resume_heatmap(
    resume_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not resume:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found.")

    return build_heatmap(resume.parsedJson)

@router.get("/v1/resumes/{resume_id}/ats-simulation")
def get_resume_ats_simulation(
    resume_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not resume:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found.")

    return simulate_ats(resume.parsedJson)

class QuestionsRequest(AnalyzeRequest):
    jobDescription: str = Field("", max_length=6000)
    persona: str = Field("", max_length=40)


@router.post("/v1/resumes/{resume_id}/interview/questions")
@limiter.limit("10/minute")
def create_interview_questions(request: Request, response: Response, resume_id: str, payload: QuestionsRequest,
                               user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    resume = db.query(Resume).filter_by(id=resume_id, userId=user.id).first()
    if not resume:
        raise HTTPException(404, "Resume not found.")
    job = payload.jobDescription
    if payload.jobDescriptionId:
        jd = db.query(JobDescription).filter_by(id=payload.jobDescriptionId, userId=user.id).first()
        if not jd:
            raise HTTPException(404, "Job description not found.")
        job = jd.rawText
    persona = payload.persona if payload.persona in ("staff", "manager", "recruiter") else None
    result = generate_questions(resume.rawText, job, persona)
    return {**result, "questions": result["questions"][:3], "count": 3}


class InterviewFeedbackRequest(BaseModel):
    answer: str = Field(pattern=r"\S", max_length=8000)
    question: str = Field(min_length=1, max_length=4000)
    competency: str = Field(min_length=1, max_length=4000)
    jobDescription: str = Field("", max_length=6000)


@router.post("/v1/resumes/{resume_id}/interview/feedback")
@limiter.limit("10/minute")
def create_interview_feedback(request: Request, response: Response, resume_id: str, payload: InterviewFeedbackRequest,
                              user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    resume = db.query(Resume).filter_by(id=resume_id, userId=user.id).first()
    if not resume:
        raise HTTPException(404, "Resume not found.")
    return generate_feedback(payload.answer, payload.question, payload.competency,
                             payload.jobDescription, resume.rawText)


@router.post("/v1/resumes/{resume_id}/tailor/{jd_id}")
@limiter.limit("10/minute")
def tailor_resume(request: Request, response: Response,
    resume_id: str,
    jd_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    jd = db.query(JobDescription).filter(JobDescription.id == jd_id, JobDescription.userId == user.id).first()

    if not resume or not jd:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Resume or Job Description not found or unauthorized."
        )

    return generate_tailored_resume(resume.rawText, jd.rawText, resume.parsedJson)



@router.get("/v1/resumes/{resume_id}/proof-of-work")
@limiter.limit("10/minute")
def get_proof_of_work(request: Request, response: Response,
    resume_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    resume = db.query(Resume).filter(Resume.id == resume_id, Resume.userId == user.id).first()
    if not resume:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resume not found.")

    return verify_proof_of_work(resume.rawText)



class KeywordMatchRequest(BaseModel):
    resumeText: str = Field(min_length=1, max_length=20000)
    jdText: str = Field(min_length=1, max_length=20000)


@router.post("/v1/keywords/match")
@limiter.limit("60/minute")
def match_resume_keywords(request: Request, response: Response,
    payload: KeywordMatchRequest,
    user: Optional[User] = Depends(get_current_user_optional),
):
    """Deterministic lexical keyword match between resume text and a pasted
    job description. No model call — used for the live ATS preview."""
    from ..services.analysis.keyword_matcher import match_keywords
    result = match_keywords(payload.resumeText[:12000], payload.jdText[:8000])
    matched = result.get("matched") or []
    missing = result.get("missing") or []
    total = len(matched) + len(missing)
    return {
        "score": result.get("score", 0),
        "matched": matched,
        "missing": missing,
        "matchedCount": len(matched),
        "total": total or result.get("total", 0),
        "matchRate": result.get("matchRate", "0/0"),
    }
