"""
ResumeIQ — Apply accepted improve edits to produce a versioned revision.

Edits are matched strictly: the original_text must occur in the current resume
text. Placeholders like [ADD REAL METRIC] are preserved verbatim so the
candidate knows a real number must be supplied. Applying an edit that cannot
be matched is reported as missed and never silently rewritten.
"""

from __future__ import annotations

import re
from typing import Any, Dict, List, Tuple

BULLET_LINE = re.compile(r"^(\s*[•●■◆▪→\-*]\s+)(.+)$")


def _match_edit(text: str, original: str, suggested: str) -> Tuple[str, bool]:
    """
    Replace the first occurrence of original (as a whole line when possible).

    Returns (new_text, applied). If exact substring matching fails, tries a
    whole-line match ignoring leading/trailing whitespace and bullet marker
    alignment. Does not modify anything else in the document.
    """
    target = original.strip()
    if not target:
        return text, False

    # 1) Exact substring (preserves all surrounding context).
    if target in text:
        return text.replace(target, suggested, 1), True

    # 2) Whole-line match: find a line whose stripped content equals target.
    lines = text.split("\n")
    for i, line in enumerate(lines):
        if line.strip() == target:
            indent = line[: len(line) - len(line.lstrip())]
            lines[i] = indent + suggested.strip("\n")
            return "\n".join(lines), True

    # 3) Bullet-aware match: the model may include a bullet marker that the
    #    resume stores differently; match the body after the marker.
    m = BULLET_LINE.match(original)
    if m:
        body = m.group(2).strip()
        if body in text:
            return text.replace(body, suggested.strip("\n"), 1), True

    return text, False


def apply_edits(resume_text: str, edits: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    Apply accepted edits in order.

    Returns:
      {
        "new_text": str,
        "applied": int,
        "missed": [{"original_text":..., "reason":...}],
        "unchanged": bool
      }
    """
    if not resume_text:
        return {"new_text": resume_text, "applied": 0, "missed": [], "unchanged": True}

    new_text = resume_text
    applied = 0
    missed: List[Dict[str, Any]] = []

    for idx, edit in enumerate(edits or [], start=1):
        if not isinstance(edit, dict):
            missed.append({"index": idx, "original_text": str(edit), "reason": "edit is not an object"})
            continue
        original = str(edit.get("original_text") or edit.get("original") or "")
        suggested = str(edit.get("suggested_text") or edit.get("suggested") or "")
        if not original or not suggested:
            missed.append({"index": idx, "original_text": original[:200], "reason": "empty original or suggested text"})
            continue

        new_text, ok = _match_edit(new_text, original, suggested)
        if ok:
            applied += 1
        else:
            missed.append({"index": idx, "original_text": original[:200], "reason": "original_text not found in resume"})

    return {
        "new_text": new_text,
        "applied": applied,
        "missed": missed,
        "unchanged": applied == 0,
    }