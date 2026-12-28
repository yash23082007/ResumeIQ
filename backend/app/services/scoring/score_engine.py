"""
ResumeIQ — Composite Scoring Engine (deterministic heuristics only)
Orchestrates sub-scorers (ATS heuristics, content impact via verb scoring,
keyword matching, formatting, readability, bias detection) into an explainable
composite score and narrative summary. This module contains NO machine learning
and calls NO external API. "AI" feedback text is produced by the external
provider layer (app/services/external/) and is stored separately as suggestions.
"""

from typing import Dict, Any, Optional
from sqlalchemy.orm import Session

from ..analysis.ats_checker import check_ats_compatibility, simulate_ats
from ..analysis.keyword_matcher import match_keywords
from ..analysis.verb_scorer import score_all_bullets
from ..analysis.readability import analyze_readability
from ..analysis.bias_detector import detect_bias
from ..analysis.heatmap import build_heatmap

WEIGHTS = {
    "content_impact": 0.30,
    "ats_compatibility": 0.25,
    "keyword_relevance": 0.20,
    "formatting": 0.15,
    "readability": 0.10,
}

METHODOLOGY_VERSION = "2026.08.1"

def compute_formatting_score(parsed_json: Dict[str, Any]) -> int:
    """Compute formatting score based on layout structure and word count."""
    if not parsed_json:
        return 50

    score = 100
    sections = parsed_json.get("sections", {}) or {}
    layout = parsed_json.get("layout", {}) or {}

    expected_sections = ["summary", "experience", "education", "skills"]
    found_sections = list(sections.keys())
    missing_sections = [s for s in expected_sections if s not in found_sections]
    score -= len(missing_sections) * 8

    word_count = parsed_json.get("wordCount", 0)
    if word_count < 200:
        score -= 15
    elif word_count < 300:
        score -= 5
    elif word_count > 1200:
        score -= 10

    if layout.get("pageCount", 1) > 2:
        score -= 10

    exp_sec = sections.get("experience")
    if isinstance(exp_sec, dict) and len(exp_sec.get("bullets", [])) < 3:
        score -= 10

    return max(score, 0)

def compute_analysis_confidence(parsed_json: Dict[str, Any], raw_text: str, has_target_role: bool) -> float:
    """Compute confidence score for the analysis."""
    confidence = 0.8 if len(raw_text.strip()) >= 200 else 0.55
    sections = (parsed_json or {}).get("sections", {}) or {}
    if len(sections) >= 3:
        confidence += 0.08
    if has_target_role:
        confidence += 0.08
    if (parsed_json or {}).get("layout", {}).get("hasImages"):
        confidence -= 0.15
    return max(0.0, min(1.0, round(confidence * 100) / 100))

def generate_narrative(sub_scores: Dict[str, Any], findings: Dict[str, Any], overall_score: float) -> str:
    """Generate concise, actionable narrative summary from analysis metrics."""
    parts = []

    if overall_score >= 80:
        parts.append(f"Your resume scores {overall_score}/100 — strong overall profile with solid ATS alignment.")
    elif overall_score >= 60:
        parts.append(f"Your resume scores {overall_score}/100 — good foundation with specific opportunities to increase impact.")
    else:
        parts.append(f"Your resume scores {overall_score}/100 — critical areas in structure and content require optimization.")

    ats_issues = findings.get("ats", {}).get("issues", [])
    if ats_issues:
        parts.append(f"{len(ats_issues)} ATS compatibility issue(s) detected that could affect automatic recruiter screening.")

    weak_bullets = findings.get("impact", {}).get("summary", {}).get("weak", 0)
    if weak_bullets > 0:
        parts.append(f"{weak_bullets} bullet point(s) use passive verbs — upgrading to STAR-format action verbs with quantified metrics will boost score.")

    readability_stats = findings.get("readability", {})
    if readability_stats.get("buzzwords"):
        parts.append(f"Found {len(readability_stats['buzzwords'])} cliché buzzword(s); replace with tangible achievements.")

    return " ".join(parts)


def calculate_resume_score(
    raw_text: str,
    parsed_json: Dict[str, Any],
    jd_text: Optional[str] = None
) -> Dict[str, Any]:
    """
    Pure standalone scoring function. Calculates composite score, sub-scores,
    and findings without database side-effects. Rewrites are NOT generated here:
    the Improve flow calls the external provider layer and validates every edit
    against the numeric-claim guard before applying it.
    """
    ats_result = check_ats_compatibility(parsed_json)
    ats_sim_result = simulate_ats(parsed_json)
    keyword_result = match_keywords(raw_text, jd_text)
    verb_result = score_all_bullets(parsed_json)
    readability_result = analyze_readability(raw_text)
    bias_result = detect_bias(raw_text)
    heatmap_result = build_heatmap(parsed_json)
    formatting_score = compute_formatting_score(parsed_json)

    sub_scores = {
        "content_impact": verb_result.get("score", 0),
        "ats_compatibility": ats_result.get("score", 0),
        "keyword_relevance": keyword_result.get("score", 0) if jd_text else None,
        "formatting": formatting_score,
        "readability": readability_result.get("score", 0),
    }

    active_weights = {k: v for k, v in WEIGHTS.items() if sub_scores[k] is not None}
    total_weight = sum(active_weights.values())
    overall = sum(sub_scores[k] * (w / total_weight) for k, w in active_weights.items())
    overall_score = round(overall * 10) / 10

    weak_bullets = [
        b for b in verb_result.get("bullets", [])
        if b.get("verbTier") == "weak" or not b.get("quantified")
    ]
    # Deterministic scoring does not rewrite text. Edits are produced by the
    # external Improve flow (app/services/external/improve.py) and are grounded
    # and numeric-guarded before application. Kept empty so no offline "AI".
    rewrites: list = []

    findings = {
        "ats": ats_result,
        "atsSimulation": ats_sim_result,
        "keywords": keyword_result,
        "impact": verb_result,
        "readability": readability_result,
        "bias": bias_result,
        "formatting": {"score": formatting_score},
        "methodologyVersion": METHODOLOGY_VERSION,
        "scoringType": "deterministic-heuristics",
        "confidence": compute_analysis_confidence(parsed_json, raw_text, bool(jd_text)),
        "scoreWarnings": (
            ([] if jd_text else ["No target role was provided; role relevance is not included in the composite score."]) +
            (["Some document content may be image-based and unavailable to text analysis."] if parsed_json.get("layout", {}).get("hasImages") else [])
        ),
        "rewrites": rewrites,
        "heatmap": heatmap_result,
    }
    findings["narrative"] = generate_narrative(sub_scores, findings, overall_score)

    return {
        "overallScore": overall_score,
        "subScores": sub_scores,
        "findings": findings,
        "heatmapData": heatmap_result,
    }


def run_full_analysis_sync(
    db: Session,
    analysis_id: str,
    resume_obj: Any,
    job_description_id: Optional[str] = None,
    user_id: Optional[str] = None
):
    """Execute complete analysis pipeline synchronously and update DB record."""
    from ...database import Analysis, JobDescription

    analysis = db.query(Analysis).filter(Analysis.id == analysis_id).first()
    if not analysis:
        return

    try:
        started_at = __import__("time").perf_counter()
        analysis.status = "processing"
        analysis.stage = "parsed"
        analysis.progress = 10
        analysis.methodologyVersion = METHODOLOGY_VERSION
        db.commit()
        parsed_json = resume_obj.parsedJson or {}
        raw_text = resume_obj.rawText or ""

        # Fetch JD if provided
        jd_text = None
        if job_description_id:
            jd_query = db.query(JobDescription).filter(JobDescription.id == job_description_id)
            if user_id:
                jd_query = jd_query.filter(JobDescription.userId == user_id)
            jd_obj = jd_query.first()
            if jd_obj:
                jd_text = jd_obj.rawText

        # ─── Run All Sub-Scorers ─────────────────────────────────
        ats_result = check_ats_compatibility(parsed_json)
        ats_sim_result = simulate_ats(parsed_json)
        analysis.stage = "ats"
        analysis.progress = 30
        db.commit()
        keyword_result = match_keywords(raw_text, jd_text)
        analysis.stage = "keywords"
        analysis.progress = 45
        db.commit()
        verb_result = score_all_bullets(parsed_json)
        readability_result = analyze_readability(raw_text)
        analysis.stage = "readability"
        analysis.progress = 72
        db.commit()
        bias_result = detect_bias(raw_text)
        heatmap_result = build_heatmap(parsed_json)
        analysis.stage = "heatmap"
        analysis.progress = 85
        db.commit()
        formatting_score = compute_formatting_score(parsed_json)

        # ─── Sub-Scores ──────────────────────────────────────────
        sub_scores = {
            "content_impact": verb_result.get("score", 0),
            "ats_compatibility": ats_result.get("score", 0),
            "keyword_relevance": keyword_result.get("score", 0) if jd_text else None,
            "formatting": formatting_score,
            "readability": readability_result.get("score", 0),
        }

        # ─── Overall Composite Score Calculation ────────────────
        active_weights = {k: v for k, v in WEIGHTS.items() if sub_scores[k] is not None}
        total_weight = sum(active_weights.values())
        overall = sum(sub_scores[k] * (w / total_weight) for k, w in active_weights.items())
        overall_score = round(overall * 10) / 10

        # ─── Findings (no local rewrites) ────────────────────────
        weak_bullets = [
            b for b in verb_result.get("bullets", [])
            if b.get("verbTier") == "weak" or not b.get("quantified")
        ]
        # Rewrites are external-only; see app/services/external/improve.py.
        rewrites: list = []

        findings = {
            "ats": ats_result,
            "atsSimulation": ats_sim_result,
            "keywords": keyword_result,
            "impact": verb_result,
            "readability": readability_result,
            "bias": bias_result,
            "formatting": {"score": formatting_score},
            "methodologyVersion": METHODOLOGY_VERSION,
        "scoringType": "deterministic-heuristics",
            "confidence": compute_analysis_confidence(parsed_json, raw_text, bool(jd_text)),
            "scoreWarnings": (
                ([] if jd_text else ["No target role was provided; role relevance is not included in the composite score."]) +
                (["Some document content may be image-based and unavailable to text analysis."] if parsed_json.get("layout", {}).get("hasImages") else [])
            ),
            "rewrites": rewrites,
            "heatmap": heatmap_result,
        }

        findings["narrative"] = generate_narrative(sub_scores, findings, overall_score)

        # ─── Update Database Record ─────────────────────────────
        analysis.overallScore = overall_score
        analysis.subScores = sub_scores
        analysis.findings = findings
        analysis.heatmapData = heatmap_result
        analysis.status = "completed"
        analysis.stage = "scored"
        analysis.progress = 100
        analysis.durationMs = round((__import__("time").perf_counter() - started_at) * 1000)
        db.commit()

        print(f"Analysis {analysis_id} completed successfully - Overall Score: {overall_score}")

    except Exception:
        import traceback
        print(f"Analysis {analysis_id} failed")
        traceback.print_exc()
        db.rollback()
        analysis.status = "failed"
        analysis.stage = "failed"
        analysis.errorCode = "ENGINE_ERROR"
        analysis.errorMessage = "The analysis could not be completed. Try again or upload a text-based document."
        analysis.findings = {"errorCode": analysis.errorCode, "message": analysis.errorMessage}
        db.commit()

def run_analysis_job(analysis_id: str, resume_id: str, job_description_id: Optional[str] = None, user_id: Optional[str] = None):
    """Own the database session for work that outlives the request."""
    from ...database import SessionLocal, Resume
    db = SessionLocal()
    try:
        resume = db.query(Resume).filter(Resume.id == resume_id).first()
        if resume:
            run_full_analysis_sync(db, analysis_id, resume, job_description_id, user_id)
    finally:
        db.close()
