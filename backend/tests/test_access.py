"""Exercise optional account methods without contacting a mail or identity service."""
import os
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.routes import access

BASE = "/api/v1/auth"


def enable(monkeypatch, **config):
    for key, value in dict(PUBLIC_APP_URL="http://localhost:3000",
                           CORS_ORIGINS="http://localhost:3000", **config).items():
        monkeypatch.setattr(access.settings, key, value)


def test_password_recovery(monkeypatch):
    enable(monkeypatch, SMTP_HOST="test.invalid", SMTP_FROM="qa@example.org")
    mail = []
    monkeypatch.setattr(access, "send_link", lambda address, token: mail.append((address, token)))
    client = TestClient(app)
    other = TestClient(app)
    email = os.urandom(8).hex() + "@example.org"
    auth = dict(email=email, password="first-password")
    assert client.post(BASE+"/register", json=auth).status_code == 201
    assert other.post(BASE+"/login", json=auth).status_code == 200
    unknown = client.post(BASE+"/forgot", json=dict(email="missing@example.org"))
    known = client.post(BASE+"/forgot", json=dict(email=email))
    assert known.status_code == 200 and unknown.json() == known.json()
    assert len(mail) == 1 and mail[0][0] == email
    reset = dict(token=mail[0][1], password="second-password")
    assert client.post(BASE+"/reset", json=reset).status_code == 200
    assert client.post(BASE+"/reset", json=reset).status_code == 400
    assert other.get(BASE+"/me").status_code == 401
    assert client.post(BASE+"/login", json=auth).status_code == 401
    login = client.post(BASE+"/login", json=dict(email=email,password=reset["password"],remember=False))
    assert login.status_code == 200 and "max-age" not in login.headers["set-cookie"].lower()
    assert client.get(BASE+"/me").json()["user"]["email"] == email


def test_social_login(monkeypatch):
    enable(monkeypatch, GOOGLE_CLIENT_ID="example", GOOGLE_CLIENT_SECRET="test",
           GITHUB_CLIENT_ID="example", GITHUB_CLIENT_SECRET="test")
    client = TestClient(app, follow_redirects=False)
    email = os.urandom(8).hex()+"@example.org"
    monkeypatch.setattr(access, "identity", lambda provider, code, verifier: ("123",email))
    assert client.get(BASE+"/options").json()["providers"] == ["google","github"]
    for provider, valid, redirect in [("google",False,"/auth?issue=provider"),
                                      ("google",True,"/dashboard"),("google",True,"/dashboard"),
                                      ("github",True,"/auth?issue=existing")]:
        path = BASE+"/oauth/"+provider
        response = client.get(path)
        query = parse_qs(urlsplit(response.headers["location"]).query)
        assert query["code_challenge_method"] == ["S256"]
        state = query["state"][0] if valid else "invalid"
        result = client.get(path+"/callback",params=dict(code="test",state=state))
        assert result.headers["location"] == redirect
        assert "riq_flow" not in client.cookies
        if redirect == "/dashboard":
            assert client.get(BASE+"/me").json()["user"]["email"] == email
            client.post(BASE+"/logout")
        else:
            assert client.get(BASE+"/me").status_code == 401



def test_change_password_and_profile():
    client = TestClient(app)
    auth = dict(email=os.urandom(8).hex()+"@example.org", password="old-password")
    assert client.post(BASE+"/register", json=auth).status_code == 201
    old = client.cookies.get("resumeiq_session")
    for change in [dict(fullName="Test User"),dict(weeklyReminders=False)]:
        assert client.patch(BASE+"/privacy",json={"settings":change}).status_code == 200
    assert client.get(BASE+"/me").json()["user"]["privacySettings"]["fullName"] == "Test User"
    assert client.post(BASE+"/password",json=dict(current="wrong",password="next-password")).status_code == 400
    assert client.post(BASE+"/password",json=dict(current=auth["password"],password="next-password")).status_code == 200
    assert client.get(BASE+"/me").status_code == 200
    assert client.get(BASE+"/me",headers={"Authorization":"Bearer "+old}).status_code == 401
    assert client.post(BASE+"/logout").status_code == 200
    assert client.post(BASE+"/login",json={**auth,"password":"next-password"}).status_code == 200
