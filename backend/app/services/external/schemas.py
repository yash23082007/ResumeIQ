"""
ResumeIQ — External LLM response contracts and post-validation guards.

The LLM is instructed to emit strict JSON; these Pydantic models enforce the
schema server-side and reject anything that does not satisfy the product's
integrity rules:

  * Roast critiques must cite a verbatim quote from the extracted resume text.
    Items whose quote is not found are dropped (never invented).
  * Improve edits may not introduce new numeric claims. Any number, currency
    amount, or time duration in a suggestion that is absent from the original
    text causes the edit to be rejected. The only permitted non-source
    quantity is the literal placeholder `[ADD REAL METRIC]`, which tells the
    user what real number to supply.
"""

from __future__ import annotations

import json
import re
from typing import Any, Dict, Iterable, List, Optional, Tuple

from pydantic import BaseModel, Field, field_validator

# ---------------------------------------------------------------------------
# Response models
# ---------------------------------------------------------------------------

SEVERITIES = ("critical", "high", "medium", "low")
EDIT_TYPES = ("wording", "structure", "impact", "keyword")


class RoastItem(BaseModel):
    category: str = Field(..., min_length=1, max_length=80)
    severity: str
    title: str = Field(..., min_length=1, max_length=160)
    critique: str = Field(..., min_length=1, max_length=4000)
    resume_quote: str = Field(..., min_length=1, max_length=4000)
    why_it_hurts: str = Field(..., min_length=1, max_length=2000)
    suggested_fix: str = Field(..., min_length=1, max_length=2000)

    @field_validator("severity")
    @classmethod
    def _check_severity(cls, v: str) -> str:
        v = (v or "").strip().lower()
        if v not in SEVERITIES:
            raise ValueError(f"severity must be one of {SEVERITIES}")
        return v


class RoastResponse(BaseModel):
    items: List[RoastItem]


class ImproveEdit(BaseModel):
    section: str = Field(..., min_length=1, max_length=80)
    original_text: str = Field(..., min_length=1)
    suggested_text: str = Field(..., min_length=1)
    reason: str = Field(..., min_length=1, max_length=2000)
    type: str
    confidence: float = Field(..., ge=0.0, le=1.0)

    @field_validator("type")
    @classmethod
    def _check_type(cls, v: str) -> str:
        v = (v or "").strip().lower()
        if v not in EDIT_TYPES:
            raise ValueError(f"type must be one of {EDIT_TYPES}")
        return v


class ImproveResponse(BaseModel):
    edits: List[ImproveEdit]


class InterviewQuestion(BaseModel):
    question: str = Field(..., min_length=10, max_length=2000)
    competency: str = Field(..., min_length=1, max_length=80)
    competency_area: Optional[str] = None
    weight: Optional[float] = None


class InterviewQuestionsResponse(BaseModel):
    questions: List[InterviewQuestion]


class InterviewFeedback(BaseModel):
    strengths: List[str] = Field(default_factory=list)
    gaps: List[str] = Field(default_factory=list)
    grounded_evidence: List[str] = Field(default_factory=list)
    follow_up_question: str = Field(..., min_length=1, max_length=2000)


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

PLACEHOLDER_METRIC = "[ADD REAL METRIC]"
_PLACEHOLDER_METRIC = PLACEHOLDER_METRIC
_PLACEHOLDER_RE = re.compile(r"\[ADD REAL METRIC\]")


def _normalize_text(text: str) -> str:
    """Collapse whitespace and normalize dashes so quote matching is robust."""
    if not text:
        return ""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def extract_json(text: str) -> Any:
    """Extract the first JSON value from model output, tolerating fences/prose."""
    if text is None:
        raise ValueError("empty model output")
    stripped = text.strip()
    # Strip common code fences.
    fence = re.match(r"^```(?:json)?\s*(.*?)\s*```$", stripped, re.S | re.I)
    if fence:
        stripped = fence.group(1).strip()
    try:
        return json.loads(stripped)
    except json.JSONDecodeError:
        pass
    # Fall back to the first balanced {...} or [...] block.
    start, end = None, None
    for i, ch in enumerate(stripped):
        if ch in "{[":
            start = i
            opener = ch
            closer = "}" if opener == "{" else "]"
            depth = 0
            in_str = False
            escape = False
            for j in range(i, len(stripped)):
                c = stripped[j]
                if in_str:
                    if escape:
                        escape = False
                    elif c == "\\":
                        escape = True
                    elif c == '"':
                        in_str = False
                else:
                    if c == '"':
                        in_str = True
                    elif c == opener:
                        depth += 1
                    elif c == closer:
                        depth -= 1
                        if depth == 0:
                            end = j + 1
                            break
            if start is not None and end is not None:
                try:
                    return json.loads(stripped[start:end])
                except json.JSONDecodeError:
                    pass
    raise ValueError("model output did not contain parseable JSON")


def parse_response(text: str, model: type) -> Any:
    """Parse JSON and validate with a Pydantic model."""
    raw = extract_json(text)
    if isinstance(raw, dict) and "items" in raw and not hasattr(raw, "model_validate"):
        # Tolerate {"items": [...]} envelopes for roast.
        pass
    if isinstance(raw, dict):
        # Try the named key expected by the model.
        expected_fields = set(model.model_fields.keys())
        for key in ("items", "edits", "questions"):
            if key in raw and isinstance(raw[key], list):
                raw = raw[key]
                break
        else:
            # Single-object responses are not valid list responses.
            pass
    return model.model_validate(raw)


# ---------------------------------------------------------------------------
# Numeric-claim guard for improve edits
# ---------------------------------------------------------------------------

_NUMBER_RE = re.compile(
    r"(?:\$\s?\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s*(?:%|percent|%)\b|\b\d[\d,]*(?:\.\d+)?\b)"
)
_QUANTITY_RE = re.compile(
    r"\b\d[\d,]*(?:\.\d+)?\s*(?:years?|yrs?|months?|mos?|weeks?|wks?|days?|hours?|hrs?|minutes?|mins?|seconds?|secs?|users?|customers?|requests?|queries?|records?|projects?|tasks?|deployments?|employees?|clients?|leads?|team)\b",
    re.I,
)
_CURRENCY_RE = re.compile(r"\$\s?\d[\d,]*(?:\.\d+)?")


def _numeric_claims(text: str) -> set:
    """Collect numeric tokens that read as claims (including units)."""
    claims = set()
    if not text:
        return claims
    for m in _CURRENCY_RE.finditer(text):
        claims.add(m.group(0).replace(" ", ""))
    for m in _NUMBER_RE.finditer(text):
        claims.add(m.group(0).replace(" ", ""))
    for m in _QUANTITY_RE.finditer(text):
        claims.add(re.sub(r"\s+", "", m.group(0)))
    return claims


def _contains_placeholders(text: str) -> bool:
    return bool(_PLACEHOLDER_RE.search(text or ""))


def _assert_no_new_numeric_claims(original: str, suggested: str) -> Tuple[bool, str]:
    """
    Reject an edit that introduces a number not present in the original text.

    The literal `[ADD REAL METRIC]` placeholder is allowed: it is an explicit
    marker, not a fabricated claim.
    """
    if not suggested:
        return False, "empty suggestion"
    if _contains_placeholders(suggested):
        # Remove the placeholder before comparing so it does not count as a number.
        scrubbed = _PLACEHOLDER_RE.sub(" ", suggested)
    else:
        scrubbed = suggested

    orig_claims = _numeric_claims(original or "")
    new_claims = _numeric_claims(scrubbed)
    unexpected = new_claims - orig_claims
    if unexpected:
        return False, "suggested text introduces numbers not present in the original: " + ", ".join(sorted(unexpected)[:5])
    return True, ""


def enforce_improve_edit(original: str, suggested: str, max_reason_len: int = 0) -> Optional[str]:
    """
    Return an error string if the edit is not acceptable, else None.
    """
    if not original or not suggested:
        return "empty original or suggested text"
    ok, reason = _assert_no_new_numeric_claims(original, suggested)
    if not ok:
        return reason
    if suggested.strip() == original.strip():
        return "suggested text is identical to the original"
    if len(suggested) > max_reason_len and max_reason_len:
        return "suggested text too long"
    return None


def enforce_improve_edits(edits: List[Dict[str, Any]], resume_text: str) -> Tuple[List[Dict[str, Any]], List[str]]:
    """
    Validate a batch of edits against the resume text.

    Returns (accepted_edits, rejections). Any edit that introduces a numeric
    claim absent from the source is dropped, and accepted edits are normalized
    with their numeric guard status for the UI to display.
    """
    accepted: List[Dict[str, Any]] = []
    rejections: List[str] = []
    for idx, edit in enumerate(edits or [], start=1):
        if not isinstance(edit, dict):
            rejections.append(f"edit #{idx}: not an object")
            continue
        original = str(edit.get("original_text") or edit.get("original") or "")
        suggested = str(edit.get("suggested_text") or edit.get("suggested") or "")
        reason = str(edit.get("reason") or edit.get("rationale") or "")
        edit_type = str(edit.get("type") or edit.get("kind") or "wording").lower()
        section = str(edit.get("section") or "General")
        confidence = edit.get("confidence", 0.7)
        try:
            confidence = float(confidence)
        except (TypeError, ValueError):
            confidence = 0.5
        confidence = max(0.0, min(1.0, confidence))

        problem = enforce_improve_edit(original, suggested)
        if problem:
            rejections.append(f"edit #{idx} ({section}): {problem}")
            continue
        accepted.append({
            "section": section,
            "original_text": original,
            "suggested_text": suggested,
            "reason": reason,
            "type": edit_type if edit_type in EDIT_TYPES else "wording",
            "confidence": confidence,
            "has_placeholder_metric": _contains_placeholders(suggested),
            "index": idx,
        })
    return accepted, rejections


# ---------------------------------------------------------------------------
# Quote grounding for roast critiques
# ---------------------------------------------------------------------------

def _quote_variants(quote: str) -> List[str]:
    q = _normalize_text(quote)
    if not q:
        return []
    variants = [q]
    # Also allow the quote to match if the model dropped a leading bullet marker.
    variants.append(q.lstrip("-*•●■◆▪→ "))
    return [v for v in variants if v]


def enforce_roast_items(items: Iterable[Dict[str, Any]], resume_text: str) -> Tuple[List[Dict[str, Any]], List[str]]:
    """
    Drop roast items whose resume_quote is not found verbatim in the resume.
    Returns (accepted, rejections).
    """
    haystack = _normalize_text(resume_text)
    # Build a normalized haystack that also matches quote whitespace variants.
    compact_haystack = re.sub(r"\s+", " ", haystack)
    accepted: List[Dict[str, Any]] = []
    rejections: List[str] = []
    for idx, item in enumerate(items or [], start=1):
        if not isinstance(item, dict):
            rejections.append(f"roast #{idx}: not an object")
            continue
        quote = str(item.get("resume_quote") or item.get("quote") or "")
        if not quote or len(quote.strip()) < 8:
            rejections.append(f"roast #{idx}: missing or too-short resume_quote")
            continue
        q_variants = _quote_variants(quote)
        found = any(v and v in compact_haystack for v in q_variants)
        if not found:
            rejections.append(f"roast #{idx}: quote not found verbatim in resume text")
            continue
        try:
            validated = RoastItem.model_validate(item)
        except Exception as exc:
            rejections.append(f"roast #{idx}: schema violation ({exc})")
            continue
        accepted.append(validated.model_dump())
    return accepted, rejections


def build_improve_response(
    items: List[Dict[str, Any]],
    resume_text: str,
) -> Tuple[List[Dict[str, Any]], List[str]]:
    """
    Validate and normalize a batch of improve edits.

    Each edit must pass the numeric-claim guard against its own original_text.
    Accepted edits are normalized to the UI-facing shape:
      {section, original_text, suggested_text, reason, type, confidence,
       has_placeholder_metric, index}
    Rejected edits are collected with human-readable reasons.
    """
    accepted: List[Dict[str, Any]] = []
    rejections: List[str] = []
    for idx, edit in enumerate(items or [], start=1):
        if not isinstance(edit, dict):
            rejections.append(f"edit #{idx}: not an object")
            continue
        original = str(edit.get("original_text") or edit.get("original") or "")
        suggested = str(edit.get("suggested_text") or edit.get("suggested") or "")
        reason = str(edit.get("reason") or edit.get("rationale") or "")
        edit_type = str(edit.get("type") or edit.get("kind") or "wording").lower()
        section = str(edit.get("section") or "General")
        try:
            confidence = float(edit.get("confidence", 0.7))
        except (TypeError, ValueError):
            confidence = 0.5
        confidence = max(0.0, min(1.0, confidence))

        problem = enforce_improve_edit(original, suggested)
        if problem:
            rejections.append(f"edit #{idx} ({section}): {problem}")
            continue
        accepted.append({
            "section": section,
            "original_text": original,
            "suggested_text": suggested,
            "reason": reason,
            "type": edit_type if edit_type in EDIT_TYPES else "wording",
            "confidence": round(confidence, 2),
            "has_placeholder_metric": _contains_placeholders(suggested),
            "index": idx,
        })
    return accepted, rejections


def build_roast_response(items: List[Dict[str, Any]], resume_text: str) -> Dict[str, Any]:
    """Validate + rank roast items. Returns response with grounded items only."""
    accepted, rejections = enforce_roast_items(items, resume_text)
    severity_order = {s: i for i, s in enumerate(SEVERITIES)}
    accepted.sort(key=lambda it: severity_order.get(str(it.get("severity", "low")).lower(), 99))
    return {
        "items": accepted,
        "count": len(accepted),
        "rejected": rejections,
    }