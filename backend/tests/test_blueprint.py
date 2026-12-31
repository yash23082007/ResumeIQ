from pathlib import Path
import json

from fastapi.testclient import TestClient

from backend.app.database import User, get_db, SessionLocal
from backend.app.main import app
from backend.app.middleware.auth import get_current_user
from backend.app.services.external import improve, provider, schemas
from backend.app.services.analysis.keyword_matcher import extract_keywords


SAMPLE = (Path(__file__).parents[2] / "frontend/public/sample-resume.txt").read_text(encoding="utf8")


def test_sample_verified_and_applied(monkeypatch):
    monkeypatch.setattr(provider, "providers", lambda: [])
    client = TestClient(app)
    with SessionLocal() as db:
        owner = User(email="workspace@example.org", passwordHash="unused")
        other = User(email="other-workspace@example.org", passwordHash="unused")
        db.add_all([owner, other])
        db.commit()
        app.dependency_overrides[get_db] = lambda: db
        app.dependency_overrides[get_current_user] = lambda: owner
        try:
            path = "/api/v1/resumes"
            doc = client.post(path, files={"file": ("sample.txt", SAMPLE.encode())}).json()
            url = path + "/" + doc["id"]
            result = client.post(url + "/improve", json={"fresh": True}).json()
            assert 3 <= result["count"] <= 5
            applied = client.post(url + "/improve/apply", json={"edits": result["suggestions"]}).json()
            assert "Led daily standups" in applied["rawText"] and applied["version"] == 2
            assert schemas._numeric_claims(applied["rawText"]) == schemas._numeric_claims(doc["rawText"])
            assert client.patch(url, json={"name": "Resume.txt"}).status_code == 200
            copy = client.post(url + "/duplicate").json()
            assert copy["version"] == 1 and copy["versionGroupId"] != doc["versionGroupId"]
            assert copy["fileName"] == "Copy of Resume.txt"
            assert client.post(url + "/default").status_code == 200
            assert [r["id"] for r in client.get(path).json() if r["isDefault"]] == [doc["id"]]
            app.dependency_overrides[get_current_user] = lambda: other
            assert client.patch(url, json={"name": "private"}).status_code == 404
            for action in ("/duplicate", "/default"):
                assert client.post(url + action).status_code == 404
            assert client.delete(url).status_code == 404
            app.dependency_overrides[get_current_user] = lambda: owner
            assert client.delete(url).status_code == 200
            assert len(client.get(path).json()) == 2
            assert owner.privacySettings["defaultResumeId"] is None
        finally:
            app.dependency_overrides.clear()


def test_validate_inside_retry_and_bypass_cache(monkeypatch):
    calls = []
    def fixture(*args):
        calls.append(True)
        edit = dict(section="Experience", original_text="Built APIs", suggested_text="Built 7 APIs" if len(calls)==1 else "Developed APIs",
                    confidence=0.8, type="wording", reason="Clarify")
        return json.dumps({"edits": [edit]}), "fixture"
    monkeypatch.setattr(provider, "providers", lambda: [("groq","fixture","blueprint-test")])
    monkeypatch.setattr(provider, "_post", fixture)
    source = "Built  APIs"
    assert improve.generate_improve_suggestions(source)["edits"][0]["original_text"] == source
    assert len(calls) == 2
    assert improve.generate_improve_suggestions(source)["cached"]
    assert not improve.generate_improve_suggestions(source, fresh=True)["cached"]
    assert len(calls) == 3


def test_review_rules():
    item = dict(category="Clarity", title="Review", severity="high", critique="Helped is not a verb",
                resume_quote="Helped with database query optimization", why_it_hurts="Vague", suggested_fix="Clarify")
    assert not schemas.build_roast_response([item, dict(item, critique="Missing Chronological Order")], SAMPLE)["items"]
    assert extract_keywords("5+ years building PostgreSQL Redis Kafka gRPC") == {"postgresql","redis","kafka","grpc"}
