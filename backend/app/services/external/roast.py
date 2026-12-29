from .provider import structured
from .schemas import RoastResponse, build_roast_response


def generate_roast(resume_text, job=""):
    source = resume_text[:12000]
    data, meta = structured(RoastResponse,
        "Give a candid critical review with up to five concise, actionable critiques. "
        "Use the target job only to prioritize relevant feedback. Do not add skills from it. "
        "Copy a continuous resume_quote exactly, including spaces, for every item. "
        "Avoid hypothetical achievements and unsupported numeric examples.", {"resume": source, "target_job": job[:6000]})
    return {**build_roast_response(data["items"], source), **meta}
