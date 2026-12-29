"""Optional account access via email and verified provider identities."""
import base64
import hashlib
import logging
import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, EmailStr, TypeAdapter
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from ..config import settings
from ..database import User, get_db
from ..limiter import limiter
from ..middleware.auth import clear_auth_cookie, create_token, hash_password, set_auth_cookie

router = APIRouter(prefix="/v1/auth")
PROVIDERS = {
    "google": ("https://accounts.google.com/o/oauth2/v2/auth",
               "https://oauth2.googleapis.com/token", "openid email"),
    "github": ("https://github.com/login/oauth/authorize",
               "https://github.com/login/oauth/access_token", "user:email"),
}


def origin():
    url = settings.PUBLIC_APP_URL.rstrip("/")
    return url if url in settings.cors_origin_list else ""


def credentials(provider):
    return (getattr(settings, provider.upper() + "_CLIENT_ID"),
            getattr(settings, provider.upper() + "_CLIENT_SECRET"))


@router.get("/options")
def options():
    return {
        "recovery": bool(origin() and settings.SMTP_HOST and settings.SMTP_FROM),
        "providers": [p for p in PROVIDERS if origin() and all(credentials(p))],
    }


class EmailRequest(BaseModel):
    email: EmailStr


class ResetRequest(BaseModel):
    token: str
    password: str


def send_link(email, token):
    message = EmailMessage()
    message["From"] = settings.SMTP_FROM
    message["To"] = email
    message["Subject"] = "Reset your ResumeIQ password"
    message.set_content(f"Use this link within 15 minutes to choose a new password.\n"
                        f"{origin()}/auth/reset#{token}\nIf you did not request this, ignore this email.")
    try:
        with smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT,
                              context=ssl.create_default_context(), timeout=12) as smtp:
            if settings.SMTP_USERNAME:
                smtp.login(settings.SMTP_USERNAME, settings.SMTP_PASSWORD)
            smtp.send_message(message)
    except OSError:
        logging.error("Password recovery delivery failed")


@router.post("/forgot")
@limiter.limit("3/minute")
def forgot(request: Request, response: Response, payload: EmailRequest,
           tasks: BackgroundTasks, db: Session = Depends(get_db)):
    if not options()["recovery"]:
        raise HTTPException(503, "Email recovery is unavailable.")
    user = db.query(User).filter_by(email=payload.email.lower()).first()
    if user:
        token = secrets.token_urlsafe(32)
        user.resetDigest = hashlib.sha256(token.encode()).hexdigest()
        user.resetUntil = int(time.time()) + 900
        email = user.email
        db.commit()
        tasks.add_task(send_link, email, token)
    return {"message": "If the address is registered, check your inbox for a reset link."}


@router.post("/reset")
@limiter.limit("5/minute")
def reset(request: Request, response: Response, payload: ResetRequest, db: Session = Depends(get_db)):
    if len(payload.password) < 8 or len(payload.password.encode()) > 72:
        raise HTTPException(400, "Use at least 8 characters and at most 72 bytes.")
    digest = hashlib.sha256(payload.token.encode()).hexdigest()
    valid = db.query(User).filter(User.resetDigest == digest, User.resetUntil > int(time.time()))
    if not valid.update({User.passwordHash: hash_password(payload.password),
                         User.resetDigest: None, User.resetUntil: None,
                         User.sessionVersion: User.sessionVersion + 1}, synchronize_session=False):
        raise HTTPException(400, "This link is invalid or expired. Request a new link.")
    db.commit()
    clear_auth_cookie(response)
    return {"message": "Password changed. Sign in with your new password."}


def callback_url(provider):
    return f"{origin()}/api/v1/auth/oauth/{provider}/callback"


@router.get("/oauth/{provider}")
def start(provider: str):
    if provider not in options()["providers"]:
        raise HTTPException(404, "Sign-in provider unavailable.")
    endpoint, _, scope = PROVIDERS[provider]
    verifier = secrets.token_urlsafe(48)
    state = secrets.token_urlsafe(32)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    query = urlencode(dict(client_id=credentials(provider)[0], redirect_uri=callback_url(provider),
                           scope=scope, state=state, response_type="code",
                           code_challenge=challenge, code_challenge_method="S256"))
    result = RedirectResponse(endpoint + "?" + query, 302)
    result.set_cookie("riq_flow", f"{provider}.{state}.{verifier}", max_age=600, httponly=True,
                      secure=origin().startswith("https:"), samesite="lax", path="/api/v1/auth/oauth")
    return result


def identity(provider, code, verifier):
    client_id, secret = credentials(provider)
    with httpx.Client(timeout=10, headers={"Accept": "application/json"}) as client:
        token = client.post(PROVIDERS[provider][1], data=dict(
            code=code, client_id=client_id, client_secret=secret, redirect_uri=callback_url(provider),
            grant_type="authorization_code", code_verifier=verifier)).raise_for_status().json()
        client.headers["Authorization"] = "Bearer " + token["access_token"]
        if provider == "google":
            info = client.get("https://openidconnect.googleapis.com/v1/userinfo").raise_for_status().json()
            if info.get("email_verified") is not True:
                raise ValueError()
            return info["sub"], info["email"]
        profile = client.get("https://api.github.com/user").raise_for_status().json()
        emails = client.get("https://api.github.com/user/emails").raise_for_status().json()
        return str(profile["id"]), next(e["email"] for e in emails if e["primary"] and e["verified"])


@router.get("/oauth/{provider}/callback")
def callback(provider: str, request: Request, code: str = "", state: str = "",
             db: Session = Depends(get_db)):
    def finish(path):
        result = RedirectResponse(path, 303)
        result.delete_cookie("riq_flow", path="/api/v1/auth/oauth")
        return result

    flow = request.cookies.get("riq_flow", "").split(".")
    if (provider not in options()["providers"] or not code or len(flow) != 3
            or flow[0] != provider or not secrets.compare_digest(state.encode(), flow[1].encode())):
        return finish("/auth?issue=provider")
    try:
        subject, address = identity(provider, code, flow[2])
        email = TypeAdapter(EmailStr).validate_python(address).lower()
        if not subject:
            raise ValueError()
    except (httpx.HTTPError, ValueError, KeyError, TypeError, StopIteration):
        return finish("/auth?issue=provider")
    key = f"{provider}:{subject}"
    user = db.query(User).filter_by(oauthSubject=key).first()
    if user is None:
        # Never attach a new external identity to an existing account by email alone.
        user = User(email=email, passwordHash=hash_password(secrets.token_urlsafe(32)), oauthSubject=key)
        db.add(user)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            return finish("/auth?issue=existing")
    result = finish("/dashboard")
    set_auth_cookie(result, create_token(user.id, user.sessionVersion))
    return result
