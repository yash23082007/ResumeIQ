from .provider import structured
from .schemas import RoastResponse, build_roast_response


def generate_roast(resume_text, job=""):
    source = resume_text[:12000]
    def check(parsed):
        if not build_roast_response(parsed.model_dump()["items"], source)["items"]:
            raise ValueError("No supported critiques")

    data, meta = structured(RoastResponse,
        "Give a candid critical review with up to five concise, actionable critiques. "
        "Use the target job only to prioritize relevant feedback. Do not add skills from it. "
        "Copy a continuous resume_quote exactly, including spaces, for every item. "
        "Reverse chronological roles are correct. Helped and Assisted are verbs. "
        "Explain vague contributions without denying these are verbs. "
        "Avoid hypothetical achievements and unsupported numeric examples.", {"resume": source, "target_job": job[:6000]}, check=check)
    return {**build_roast_response(data["items"], source), **meta}
