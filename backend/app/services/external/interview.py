"""
ResumeIQ — AI Interview (Free) (external LLM only)

Role-grounded questions are generated from resume + optional job description.
Feedback per answer must be grounded in the candidate's actual answer and may
only reference evidence from that answer.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

from .provider import ChatRequest, ProviderUnavailableError, chat_completion
from .schemas import InterviewFeedback, InterviewQuestion, InterviewQuestionsResponse, extract_json

logger = logging.getLogger("resumeiq.external.interview")

MAX_RESUME_CHARS = 12000
MAX_JD_CHARS = 8000
MIN_QUESTIONS, MAX_QUESTIONS = 5, 8

SYSTEM_PROMPT = (
    "You are a senior technical interviewer. You write role-grounded interview "
    "questions from a resume and optional job description only. "
    "Return JSON matching the required schema exactly."
)

QUESTIONS_USER_PROMPT = """Generate interview questions for this candidate.

RULES:
1. Every question must be grounded in the resume and/or job description provided. Do not ask about facts not present in either.
2. Ask {count} questions. Vary the competency tags across: technical depth, problem solving, collaboration, communication, ownership/impact, domain/role fit.
3. Each question must be answerable by the candidate from their stated experience.
4. Return a JSON object with a "questions" array. Each item: {{"question": "...", "competency": "<short tag>"}}.

RESUME TEXT:
{resume_text}

JOB DESCRIPTION (optional, may be empty):
{jd_text}

RESPONSE FORMAT — return ONLY:
{{"questions": [{{"question": "...", "competency": "..."}}]}}"""


FEEDBACK_SYSTEM_PROMPT = (
    "You are a senior technical interviewer giving structured feedback on a candidate's answer. "
    "Ground every claim in the candidate's answer text. Do not invent facts. "
    "Return JSON matching the required schema exactly."
)

FEEDBACK_USER_PROMPT = """Candidate answer:
{answer}

Context: this answer relates to the question: {question}
Competency: {competency}
Job description (if any):
{jd_text}

RULES:
1. strengths: 1-4 things the answer did well, quoted or clearly traceable to the answer.
2. gaps: 0-4 gaps or follow-up areas, traceable to what the answer did not cover.
3. grounded_evidence: 1-5 short verbatim excerpts from the candidate's answer that support the strengths/gaps.
4. follow_up_question: one concise follow-up question that probes the weakest grounded area.

RESPONSE FORMAT — return ONLY:
{{"strengths": ["..."], "gaps": ["..."], "grounded_evidence": ["..."], "follow_up_question": "..."}}"""


def _build_questions_request(resume_text: str, jd_text: Optional[str]) -> ChatRequest:
    prompt = QUESTIONS_USER_PROMPT.format(
        count=6,
        resume_text=resume_text[:MAX_RESUME_CHARS],
        jd_text=(jd_text or "")[:MAX_JD_CHARS] or "(none)",
    )
    return ChatRequest(
        messages=[
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        max_tokens=2500,
        temperature=0.5,
        response_format={"type": "json_object"},
    )


def generate_questions(resume_text: str, jd_text: Optional[str] = None) -> Dict[str, Any]:
    """Generate 5-8 role-grounded questions tagged by competency."""
    result = chat_completion(_build_questions_request(resume_text, jd_text))
    try:
        raw = extract_json(result.content)
    except ValueError:
        raise ProviderUnavailableError(
            "AI provider returned a response that was not valid JSON — retry later or add your own free key."
        )
    items = raw.get("questions") if isinstance(raw, dict) else raw
    if not isinstance(items, list):
        raise ProviderUnavailableError("AI provider response did not contain a questions list.")

    questions: List[Dict[str, Any]] = []
    seen = set()
    for item in items:
        if not isinstance(item, dict):
            continue
        q = str(item.get("question") or "").strip()
        if len(q) < 10:
            continue
        key = q.lower()
        if key in seen:
            continue
        seen.add(key)
        questions.append({
            "question": q,
            "competency": str(item.get("competency") or "General")[:80],
        })
        if len(questions) >= MAX_QUESTIONS:
            break

    if len(questions) < MIN_QUESTIONS:
        raise ProviderUnavailableError(
            "AI provider returned fewer than 5 usable questions — retry later or add your own free key."
        )

    return {
        "questions": questions,
        "count": len(questions),
        "provider": result.provider,
        "model": result.model,
        "latency_ms": result.latency_ms,
        "cached": result.cached,
    }


def _build_feedback_request(answer: str, question: str, competency: str, jd_text: Optional[str]) -> ChatRequest:
    prompt = FEEDBACK_USER_PROMPT.format(
        answer=answer[:8000],
        question=question[:1000],
        competency=competency[:80] or "General",
        jd_text=(jd_text or "")[:MAX_JD_CHARS] or "(none)",
    )
    return ChatRequest(
        messages=[
            {"role": "system", "content": FEEDBACK_SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        max_tokens=1200,
        temperature=0.3,
        response_format={"type": "json_object"},
    )


def generate_feedback(answer: str, question: str, competency: str, jd_text: Optional[str] = None) -> Dict[str, Any]:
    """Return structured feedback for one candidate answer."""
    if not answer or not answer.strip():
        raise ProviderUnavailableError("Answer text is empty — provide an answer before requesting feedback.")

    result = chat_completion(_build_feedback_request(answer, question, competency, jd_text))
    try:
        raw = extract_json(result.content)
    except ValueError:
        raise ProviderUnavailableError(
            "AI provider returned a response that was not valid JSON — retry later or add your own free key."
        )
    try:
        validated = InterviewFeedback.model_validate(raw)
    except Exception as exc:
        raise ProviderUnavailableError(f"AI provider feedback failed validation: {exc}")

    return {
        "strengths": validated.strengths[:8],
        "gaps": validated.gaps[:8],
        "grounded_evidence": validated.grounded_evidence[:8],
        "follow_up_question": validated.follow_up_question,
        "provider": result.provider,
        "model": result.model,
        "latency_ms": result.latency_ms,
        "cached": result.cached,
    }