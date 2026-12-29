from .provider import structured
from .schemas import enforce_improve_edits, ImproveResponse


def generate_improve_suggestions(resume_text, job=""):
    source = resume_text[:12000]
    data, meta = structured(ImproveResponse,
        "Suggest up to five precise, independent wording edits that actually change the text. "
        "Use the target job only to prioritize relevant feedback. Do not add skills from it. "
        "Copy unique original_text spans "
        "verbatim. Preserve layout, line breaks, bullets, numbers and facts. Never add quantities. "
        "For missing impact insert exactly [ADD REAL METRIC] and explain which measured number "
        "the applicant should supply in reason. Use confidence from 0 to 1.", {"resume": source, "target_job": job[:6000]})
    edits, rejected = enforce_improve_edits(data["edits"], source)
    return dict(edits=edits, count=len(edits), rejections=rejected, **meta)
