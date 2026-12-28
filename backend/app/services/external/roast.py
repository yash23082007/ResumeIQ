from .provider import structured
from .schemas import RoastResponse, build_roast_response


def generate_roast(resume_text):
    source = resume_text[:12000]
    data, meta = structured(RoastResponse,
        "Give a candid critical review with up to five concise, actionable critiques. "
        "Copy a continuous resume_quote exactly, including spaces, for every item. "
        "Avoid hypothetical achievements and unsupported numeric examples.", {"resume": source})
    return {**build_roast_response(data["items"], source), **meta}
