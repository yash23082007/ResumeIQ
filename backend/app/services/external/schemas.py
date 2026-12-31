"""Validate generated content and retain exact source spans."""
from collections import Counter
import json
import re
import unicodedata
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, ValidationError

extract_json = json.loads
SEVERITIES = ("critical", "high", "medium", "low")
PLACEHOLDER_METRIC = "[ADD REAL METRIC]"
Text = Annotated[str, Field(min_length=1, max_length=4000, pattern=r"\S")]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class RoastItem(Contract):
    category: Text
    severity: Literal["critical", "high", "medium", "low"]
    title: Text
    critique: Text
    resume_quote: Text
    why_it_hurts: Text
    suggested_fix: Text


class RoastResponse(Contract):
    items: list[RoastItem] = Field(max_length=20)


class ImproveEdit(Contract):
    section: Text
    original_text: Text
    suggested_text: Text
    reason: Text
    type: Literal["wording", "structure", "impact", "keyword"]
    confidence: float = Field(ge=0, le=1)


class ImproveResponse(Contract):
    edits: list[ImproveEdit] = Field(max_length=20)


class InterviewQuestion(Contract):
    question: Text
    competency: Text
    evidence: Text


class InterviewQuestionsResponse(Contract):
    questions: list[InterviewQuestion] = Field(min_length=3, max_length=8)


class InterviewFeedback(Contract):
    strengths: list[Text]
    gaps: list[Text]
    grounded_evidence: list[Text] = Field(min_length=1)
    follow_up_question: Text
    stronger_answer: Text | None = None


_CLAIMS = re.compile(
    r"(?:[$€£₹+-]\s*)?(?:\d+(?:[.,]\d+)*|\.\d+)(?:\s*(?:%|[+]|percent(?:age)?\b|"
    r"(?:million|billion|thousand|[kmbx×]|ms|s|hrs?|secs?|mins?|yrs?|seconds?|minutes?|hours?|days?|weeks?|months?|years?|users?|customers?|projects?|requests?|people|clients?)\b))?"
    r"|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|hundreds?|thousands?|millions?|billions?|double[ds]?|tripled|halved)\b",
    re.I,
)


def _numeric_claims(text):
    clean = unicodedata.normalize("NFKC", text.replace(PLACEHOLDER_METRIC, ""))
    return Counter(re.sub(r"\s+", "", m.group().casefold()) for m in _CLAIMS.finditer(clean))


def enforce_improve_edit(original, suggested, user_metrics=False):
    if not original.strip() or not suggested.strip() or suggested.strip() == original.strip():
        return "empty or unchanged edit"
    if not user_metrics and _numeric_claims(suggested) - _numeric_claims(original):
        return "new numeric claim"
    if re.search(r"\[[^]]+\]", suggested.replace(PLACEHOLDER_METRIC, "")) and "[" not in original:
        return "invalid placeholder"
    return None


def enforce_improve_edits(edits, resume_text, user_metric_indexes=()):
    """user_metric_indexes marks edits whose numbers were typed by the account
    owner (apply route only). Model-generated suggestions never set this, so
    provider output still cannot introduce new numeric claims."""
    accepted, rejected, spans = [], [], []
    user_metrics = set(user_metric_indexes)
    for i, item in enumerate(edits):
        try:
            edit = ImproveEdit.model_validate(item)
        except ValidationError:
            rejected.append(f"Edit {i+1} failed schema validation")
            continue
        src = edit.original_text
        start = resume_text.find(src)
        end = start + len(src)
        problem = enforce_improve_edit(src, edit.suggested_text, user_metrics=i in user_metrics)
        if start < 0 or resume_text.find(src, start + 1) >= 0:
            problem = "missing or ambiguous source"
        if any(start < b and end > a for a, b in spans):
            problem = "overlapping edits"
        if problem:
            rejected.append(f"Edit {i+1} rejected ({problem})")
            continue
        spans.append((start, end))
        accepted.append(edit.model_dump())
    return accepted, rejected


def build_roast_response(items, resume_text):
    accepted, rejected = [], []
    for i, item in enumerate(items):
        try:
            critique = RoastItem.model_validate(item)
            if critique.resume_quote not in resume_text:
                raise ValueError
            claim = " ".join([critique.category, critique.title, critique.critique]).lower()
            if "chronolog" in claim or "date order" in claim:
                # Only flag order if job date ranges show a newer role after an older one.
                starts = re.findall(r"\b((?:19|20)\d\d)\s*(?:[-–—]|to)\s*(?:present|current|(?:19|20)\d\d)", resume_text, re.I)
                if not any(a < b for a, b in zip(starts, starts[1:])):
                    raise ValueError
            if re.search(r"\b(helped|assisted|supported)\b", critique.resume_quote, re.I) and re.search(
                    r"(?:no|not|missing|without|lacks?|isn't|isn’t)\s+(?:an? )?(?:action )?verb", claim):
                raise ValueError
            accepted.append(critique.model_dump())
        except ValueError:
            rejected.append(f"Missing evidence or invalid critique {i+1}")
    accepted.sort(key=lambda item: SEVERITIES.index(item["severity"]))
    return dict(items=accepted, count=len(accepted), rejected=rejected)
