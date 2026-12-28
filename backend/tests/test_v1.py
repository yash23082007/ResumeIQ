import os
import subprocess
import sys
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.config import settings
from backend.app.services.external import provider, schemas
from backend.app.services.external.improve_apply import apply_edits
from backend.app.services.external.interview import generate_questions

# Synthetic resume excerpts, target roles, editorially selected source spans and unsafe edits.
CASES = [
    ("Developer\nMaintained APIs", "API engineer", "Maintained APIs", "Supported 9 APIs"),
    ("QA\nTested 5 modules", "Tester", "Tested 5 modules", "Cut bugs by 5%"),
    ("Bank\nSaved $12", "Treasury", "Saved $12", "Saved $12k"),
    ("Ops\nCut time by 3 hours", "Scheduler", "3 hours", "3 minutes"),
    ("Sales\nHandled 15 accounts", "Account manager", "15 accounts", "$15 revenue"),
    ("HR\nTrained new staff", "Recruiter", "Trained new staff", "Trained 10+ hires"),
    ("Finance\nPrepared forecasts", "Analyst", "Prepared forecasts", "Forecast $3.5M"),
    ("Support\nAnswered calls", "Agent", "Answered calls", "Answered 100 calls"),
    ("Mobile\nUpdated iOS app", "iOS developer", "Updated iOS app", "Grew downloads 2x"),
    ("Media\nEdited video", "Producer", "Edited video", "Edited 16 videos"),
    ("Health\nScheduled clinics", "Coordinator", "Scheduled clinics", "Scheduled 4 clinics"),
    ("Retail\nManaged inventory", "Planner", "Managed inventory", "Saved £40"),
    ("Lab\nReviewed results", "Scientist", "Reviewed results", "Accuracy of 98.5%"),
    ("School\nTaught biology", "Teacher", "Taught biology", "Taught 22 students"),
    ("Design\nBuilt prototypes", "UX designer", "Built prototypes", "Tripled conversion"),
    ("Writing\nPublished articles", "Editor", "Published articles", "Published 3 articles"),
    ("Logistics\nRouted parcels", "Dispatcher", "Routed parcels", "Routed 2,000 parcels"),
    ("Data\nReduced latency", "Data engineer", "Reduced latency", "Reduced latency by 50ms"),
    ("Cloud\nProvisioned servers", "SRE", "Provisioned servers", "Provisioned 20 servers"),
    ("Research\nInterviewed users", "Researcher", "Interviewed users", "Interviewed five users"),
]


@pytest.mark.parametrize("resume,job,quote,bad", CASES)
def test_golden(resume, job, quote, bad, monkeypatch):
    item = dict(category="Impact", severity="high", title="Scope", critique="Unclear scope",
                resume_quote=quote, why_it_hurts="Missing context", suggested_fix="Describe scope")
    assert schemas.build_roast_response([item, dict(item, resume_quote=quote+" ")], resume)["items"] == [item]
    edit = dict(section="Work", type="impact", reason="Supply measured scope", confidence=0.8,
                original_text=quote, suggested_text=bad)
    good = dict(edit, suggested_text=quote+" [ADD REAL METRIC]")
    accepted, rejected = schemas.enforce_improve_edits([edit, good], resume)
    assert accepted == [good] and len(rejected) == 1
    assert apply_edits(resume, accepted) == resume+" [ADD REAL METRIC]"
    def validate(schema, task, inputs, check):
        assert inputs == {"resume": resume, "job": job}
        questions = [dict(question=f"Describe challenge {i} as {job}", competency=job, evidence=quote) for i in range(5)]
        check(schema(questions=questions))
        with pytest.raises(ValueError):
            check(schema(questions=[dict(q, evidence=bad) for q in questions]))
        return {"questions": questions}, {}
    monkeypatch.setattr("backend.app.services.external.interview.structured", validate)
    assert generate_questions(resume, job)["count"] == 5


def account():
    client = TestClient(app)
    assert client.post("/api/v1/auth/register", json=dict(email=os.urandom(6).hex()+"@example.org",
                                                          password="test-account")).status_code == 201
    return client


def test_v1_lifecycle():
    c, other = account(), account()
    path = "/api/v1/resumes"
    def upload(name, data):
        return c.post(path, files={"file": (name, data)})
    assert upload("cv.pdf", b"Not a PDF").status_code == 400
    assert upload("cv.docx", b"PKjunk").status_code == 400
    assert upload("cv.txt", b"x" * (10 * 1024**2+1)).status_code == 413
    assert upload("cv.txt", b"x" * (11 * 1024**2)).status_code == 413
    root = Path(settings.UPLOAD_DIR)
    before = set(root.glob("*"))
    resume = upload("cv.txt", b"Software engineer\nMaintained APIs for a team of developers and wrote tests. " * 200)
    assert resume.status_code == 201, resume.text
    assert len(resume.json()["rawText"]) == 12000
    url = path + "/" + resume.json()["id"]
    assert other.get(url).status_code == 404
    assert other.post(url+"/corrections", json={"rawText":"foreign"}).status_code == 404
    for mode in ("roast","improve","interview/questions"):
        assert c.post(url+"/"+mode, json={}).status_code == 503
    edited = c.post(url+"/corrections", json={"rawText":"Engineer\nWrote tests for Python APIs."}).json()
    url = path + "/" + edited["id"]
    edit = dict(section="Work", type="wording", reason="Specificity", confidence=0.9,
                original_text="Wrote tests", suggested_text="Developed 10 tests")
    assert c.post(url+"/improve/apply", json=dict(edits=[edit])).status_code == 400
    edit["suggested_text"] = "Developed tests"
    result = c.post(url+"/improve/apply", json=dict(edits=[edit])).json()
    assert result["version"] == 3
    revision = path+"/"+result["id"]
    assert other.get(revision+"/export/txt").status_code == 404
    assert c.get(revision+"/export/txt").text == "Engineer\nDeveloped tests for Python APIs."
    for fmt, prefix in [("pdf", b"%PDF"),("docx", b"PK")]:
        assert c.get(revision+"/export/"+fmt).content.startswith(prefix)
    token = c.post("/api/v1/share/resume/"+result["id"], json={}).json()["data"]["token"]
    public = "/api/v1/public/review/"+token
    assert other.get(public).json()["data"]["resume"]["rawText"] == result["rawText"]
    assert other.delete("/api/v1/share/"+token).status_code == 404
    assert c.delete("/api/v1/share/"+token).status_code == 200
    assert other.get(public).status_code == 404
    assert set(root.glob("*")) > before
    assert c.delete("/api/v1/auth/account").status_code == 200
    assert set(root.glob("*")) == before
    assert c.get("/api/resumes").status_code == 404


def test_provider(monkeypatch):
    calls = []
    monkeypatch.setattr(settings, "GROQ_API_KEY", "suite")
    def post(client, url, **kw):
        calls.append(url)
        if len(calls) < 3:
            return httpx.Response([0,429,503][len(calls)])
        return httpx.Response(200, json={"choices":[{"message":{"content":"{}"}}]})
    monkeypatch.setattr(httpx.Client, "post", post)
    monkeypatch.setattr(provider.time, "sleep", lambda _: None)
    req = provider.ChatRequest(messages=[])
    assert not provider.chat_completion(req).cached
    assert provider.chat_completion(req).cached and len(calls) == 3
    monkeypatch.setattr(settings, "GROQ_API_KEY", "")
    with pytest.raises(provider.ProviderUnavailableError):
        provider.chat_completion(req)


def test_production():
    subprocess.run([sys.executable, "-c", """
from backend.app.main import app
from fastapi.testclient import TestClient
c = TestClient(app)
for path in ('/docs','/redoc','/openapi.json'):
    r = c.get(path)
    assert r.status_code == 404 and 'strict-transport-security' in r.headers
"""], check=True, cwd=Path(__file__).parents[2], env=dict(os.environ, APP_ENV="production",
        JWT_SECRET=os.urandom(32).hex(), STORAGE_BACKEND="database", CORS_ORIGINS="https://example.org",
        DATABASE_URL="postgresql://localhost/unused"))
