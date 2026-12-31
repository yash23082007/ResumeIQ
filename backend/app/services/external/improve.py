"""Validate inside the provider retry loop and supplement sparse results safely."""
import logging
import re

from .provider import ProviderUnavailableError, structured
from .schemas import enforce_improve_edits, ImproveResponse

log = logging.getLogger(__name__)


def wording_edits(source):
    # Conservative phrase substitutions leave the rest of each line verbatim.
    rules = (
        ("Responsible for leading", "Led", "Lead with the action."),
        ("Helped with", "Contributed to", "Clarify your supporting role."),
        ("Assisted with writing", "Co-wrote", "Name your contribution to the writing."),
        ("Was responsible for managing", "Managed", "Cut the introductory phrase."),
        ("In order to", "To", "Remove unnecessary words."),
    )
    for line in source.splitlines():
        span = line.lstrip(" \t•-*▪").rstrip()
        for prefix, verb, reason in rules:
            if span.startswith(prefix + " "):
                replacement = verb + span[len(prefix):]
                if verb == "Led":
                    replacement = replacement.replace(" and mentoring ", " and mentored ")
                yield dict(section="Experience", original_text=span, suggested_text=replacement,
                           reason=reason, type="wording", confidence=0.9)
                break


def verified(edits, source):
    candidates = []
    for edit in edits:
        original = edit["original_text"]
        if original not in source:
            # Recover extraction whitespace only. Return the actual source span
            # so preview and apply still use identical, unique evidence.
            pattern = r"\s+".join(map(re.escape, original.split()))
            matches = list(re.finditer(pattern, source))
            if len(matches) == 1:
                edit = dict(edit, original_text=matches[0].group())
        candidates.append(edit)
    valid, rejected = enforce_improve_edits(candidates, source)
    for reason in rejected:
        log.info("Improve validation: %s", reason)
    return valid, rejected


def generate_improve_suggestions(resume_text, job="", fresh=False):
    source = resume_text[:12000]
    rules, _ = enforce_improve_edits(list(wording_edits(source)), source)

    def check(parsed):
        if not verified(parsed.model_dump()["edits"], source)[0]:
            raise ValueError("No verified changes")

    try:
        data, meta = structured(ImproveResponse,
            "Rewrite three to five distinct weak sentences when possible. Use unique exact "
            "original_text spans, excluding leading bullet symbols. Change the wording. "
            "Preserve all numbers, units, facts and responsibilities. Do not add job skills. "
            "Use only [ADD REAL METRIC] for an unknown quantity. Explain what to supply. "
            "Use confidence from 0 to 1.", {"resume": source, "target_job": job[:6000]},
            check=check, fresh=fresh)
        edits, rejected = verified(data["edits"], source)
    except ProviderUnavailableError:
        if not rules:
            raise
        edits, rejected = [], []
        meta = dict(provider="local", model="wording rules", latency_ms=0, cached=False)
    if len(edits) < 3:
        # Prefer the set that preserves the most independent suggestions.
        merged, _ = enforce_improve_edits(edits + rules, source)
        edits = merged if len(merged) >= len(rules) else rules
    return dict(edits=edits[:5], count=len(edits[:5]), rejections=rejected, **meta)
