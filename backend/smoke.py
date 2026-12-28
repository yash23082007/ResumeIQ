"""Opt-in free-tier check using synthetic text only. Run from backend/."""
import httpx

from app.services.external.roast import generate_roast
from app.services.external.improve import generate_improve_suggestions
from app.services.external.interview import generate_questions, generate_feedback
from app.services.external.provider import ProviderUnavailableError

SOURCE = """Alex Example
Software developer
EXPERIENCE
Worked on testing software features and fixing bugs.
Helped the team build a Python service for handling support tickets.
Maintained PostgreSQL indexes and wrote integration tests.
EDUCATION
Bachelor of Computer Science"""
JOB = "Backend engineer building Python APIs and testing database integrations."


def check(call, *args):
    result = call(*args)
    print(call.__name__, {k: result.get(k) for k in ("provider", "model", "latency_ms", "cached", "count")})
    return result


if __name__ == "__main__":
    import logging

    def limits(response):
        print(response.status_code, {k: v for k, v in response.headers.items() if k.startswith("x-ratelimit")})
        if response.status_code >= 400:
            response.read()
            print(response.json().get("error", {}).get("code"))

    original = httpx.Client.__init__

    def init(client, *args, **kwargs):
        original(client, *args, **kwargs, event_hooks={"response": [limits]})

    httpx.Client.__init__ = init
    check(generate_roast, SOURCE)
    assert check(generate_roast, SOURCE)["cached"]
    check(generate_improve_suggestions, SOURCE)
    q = check(generate_questions, SOURCE, JOB)["questions"][0]
    check(generate_feedback, "I wrote integration tests for the Python service and reviewed failures with the team.",
          q["question"], q["competency"], JOB, SOURCE)
