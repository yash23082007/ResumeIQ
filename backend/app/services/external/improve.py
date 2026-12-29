from .provider import structured
from .schemas import enforce_improve_edits, ImproveResponse


def _has_real_edits(parsed):
    # Provider-side gate: a response where every suggested_text is empty or
    # identical to original_text is useless, so reject it inside the provider
    # loop — this triggers one fresh retry, then falls through to the next
    # provider (e.g. Gemini) instead of silently returning zero suggestions.
    edits = parsed.edits
    if not any(e.suggested_text.strip() != e.original_text.strip() for e in edits):
        raise ValueError("no edits change the text")


def generate_improve_suggestions(resume_text, job=""):
    source = resume_text[:12000]
    data, meta = structured(ImproveResponse,
        "Suggest up to five precise, independent wording edits that actually change the text. "
        "Every suggested_text MUST be a rewritten version that differs from its original_text — "
        "never copy original_text into suggested_text. "
        "Use the target job only to prioritize relevant feedback. Do not add skills from it. "
        "Copy unique original_text spans "
        "verbatim. Preserve layout, line breaks, bullets, numbers and facts. Never add quantities. "
        "For missing impact insert exactly [ADD REAL METRIC] and explain which measured number "
        "the applicant should supply in reason. Use confidence from 0 to 1.", {"resume": source, "target_job": job[:6000]},
        check=_has_real_edits)
    edits, rejected = enforce_improve_edits(data["edits"], source)
    return dict(edits=edits, count=len(edits), rejections=rejected, **meta)
