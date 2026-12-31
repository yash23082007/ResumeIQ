"""
ResumeIQ — FastAPI Application Entry Point

Zero machine learning: every intelligent feature calls an EXTERNAL OpenAI-
compatible Chat Completions API (Groq free tier primary, OpenRouter :free
fallback, optional BYOK). Deterministic code handles parsing, scoring
heuristics, readability, ATS heuristics, and proof-of-work HTTP checks only.
If every provider fails, AI requests return HTTP 503 unless Improve can
offer verified phrase-level wording edits.
"""

from contextlib import asynccontextmanager
import time
import uuid
import logging
import os
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from typing import Any, Dict

from .config import settings
import asyncio
from datetime import datetime, timedelta, timezone
from .database import Analysis, SessionLocal
from .middleware.limits import UploadLimit
from .services.external.provider import user_key, status as provider_status, ProviderUnavailableError
from .services.storage import store
from .routes.access import router as access_router
from .routes.auth import router as auth_router
from .routes.resumes import router as resumes_router
from .routes.analysis import router as analysis_router
from .routes.jobs import router as jobs_router
from .routes.drafts import router as drafts_router
from .routes.export import router as export_router
from .routes.public import router as public_router
from .routes.contact import router as contact_router
from .routes.tailor import router as tailor_router
from .routes.improve import router as improve_router

def reap_stale():
    cutoff = datetime.now(timezone.utc) - timedelta(minutes=15)
    with SessionLocal.begin() as db:
        db.query(Analysis).filter(Analysis.status.in_(["queued", "processing"]),
                                  Analysis.updatedAt < cutoff).update(
            dict(status="failed", stage="failed", errorCode="STALE",
                 errorMessage="Job timed out. Retry the analysis."), synchronize_session=False)


async def reaper():
    while True:
        await asyncio.sleep(60)
        try:
            await asyncio.to_thread(reap_stale)
        except Exception:
            logging.exception("Could not reap stale analyses")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings.validate_runtime()
    await asyncio.to_thread(reap_stale)
    task = asyncio.create_task(reaper())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


app = FastAPI(
    title="ResumeIQ API",
    description="ResumeIQ — external-LLM resume analysis (zero ML). All intelligence calls free-tier external APIs.",
    version="2026.08.1",
    lifespan=lifespan,
    docs_url=None if settings.is_prod else "/docs",
    redoc_url=None if settings.is_prod else "/redoc",
    openapi_url=None if settings.is_prod else "/openapi.json"
)

# ─── CORS Middleware ────────────────────────────────────────────────────
app.add_middleware(UploadLimit)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Accept", "Content-Type", "Authorization", "X-Request-ID", "X-Groq-Key"],
)

# ─── Request Tracking Middleware ────────────────────────────────────────
@app.middleware("http")
async def add_security_and_tracking_headers(request: Request, call_next):
    origin = request.headers.get("origin")
    if origin and request.method not in ("GET", "HEAD", "OPTIONS") and origin not in settings.cors_origin_list:
        return JSONResponse({"detail": "Origin denied."}, 403)
    request_id = str(uuid.uuid4())
    key = request.headers.get("x-groq-key", "")
    if key and (len(key) > 256 or not key.isascii() or not key.isprintable() or key.strip() != key):
        return JSONResponse({"detail": "Invalid key format."}, 400)
    token = user_key.set(key)
    try:
        response = await call_next(request)
    finally:
        user_key.reset(token)
    response.headers["cache-control"] = "no-store"
    response.headers["x-request-id"] = request_id
    response.headers["x-content-type-options"] = "nosniff"
    response.headers["x-frame-options"] = "DENY"
    response.headers["referrer-policy"] = "same-origin"
    response.headers["permissions-policy"] = "camera=(), microphone=(), geolocation=()"
    if settings.is_prod:
        response.headers["strict-transport-security"] = "max-age=31536000; includeSubDomains"
    return response

from .limiter import limiter
from slowapi.errors import RateLimitExceeded

app.state.limiter = limiter

@app.exception_handler(RateLimitExceeded)
async def rate_limit_handler(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        content={
            "error": f"Too many requests. Rate limit exceeded: {exc.detail}",
            "requestId": request.headers.get("x-request-id")
        },
        headers={"Retry-After": "60"}
    )

# ─── Global Error Handler ───────────────────────────────────────────────
@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    if isinstance(exc, RateLimitExceeded):
        return await rate_limit_handler(request, exc)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "error": "An unexpected internal server error occurred.",
            "requestId": request.headers.get("x-request-id")
        }
    )

@app.exception_handler(ProviderUnavailableError)
async def unavailable(request, exc):
    return JSONResponse({"detail": str(ProviderUnavailableError())}, 503, headers={"Retry-After": "30"})


@app.get("/api/v1/providers")
def providers():
    return provider_status()


app.include_router(access_router, prefix="/api")
app.include_router(auth_router, prefix="/api")
app.include_router(resumes_router, prefix="/api")
app.include_router(analysis_router, prefix="/api")
app.include_router(jobs_router, prefix="/api")
app.include_router(drafts_router, prefix="/api")
app.include_router(export_router, prefix="/api")
app.include_router(public_router, prefix="/api")
app.include_router(contact_router, prefix="/api")
app.include_router(tailor_router, prefix="/api")
app.include_router(improve_router, prefix="/api")
from .routes.roast import router as roast_router
app.include_router(roast_router, prefix="/api")

# ─── System Health & Methodology Endpoints ──────────────────────────────
@app.get("/api/v1/health/live")
def health_live():
    return {"status": "live"}


@app.get("/api/v1/health/ready")
def health_ready():
    try:
        with SessionLocal() as db:
            db.query(Analysis.id).limit(1).all()
        if store().ready():
            return {"status": "ready", "engine": "external-only", "storage": settings.STORAGE_BACKEND}
    except Exception:
        pass
    return JSONResponse({"status": "not_ready"}, 503)


@app.get("/api/v1/methodology/current")
def get_methodology():
    return {
        "methodologyVersion": "2026.08.1",
        "scoreDimensions": {
            "contentImpact": 0.30,
            "atsCompatibility": 0.25,
            "roleRelevance": 0.20,
            "formatting": 0.15,
            "readability": 0.10,
        },
        "limitations": [
            "ATS results are simulated heuristics, not vendor certifications.",
            "Readability scores are directional for resume fragments and technical language.",
            "A score is diagnostic and does not predict hiring outcomes.",
        ],
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.app.main:app", host=settings.HOST, port=settings.PORT, reload=settings.APP_DEBUG)
