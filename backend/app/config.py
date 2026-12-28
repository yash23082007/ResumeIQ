"""
ResumeIQ — Application Configuration (FastAPI)
Loads environment variables with robust defaults for local development and production.
"""

from pathlib import Path
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict

# Base workspace directory
BASE_DIR = Path(__file__).resolve().parent.parent.parent
ENV_PATH = BASE_DIR / ".env"

class Settings(BaseSettings):
    APP_ENV: str = "development"
    APP_DEBUG: bool = True
    PORT: int = 8000
    HOST: str = "0.0.0.0"

    # Database
    DATABASE_URL: str = "sqlite:///./data_store.db"

    # Security / Auth
    JWT_SECRET: str = "dev-secret-key-change-in-production-min-32-chars"
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRATION_MINUTES: int = 1440  # 24 hours

    # Uploads & Storage
    STORAGE_BACKEND: str = "local"
    UPLOAD_DIR: str = str(BASE_DIR / "uploads")

    # Groq (server-side only; never expose this through NEXT_PUBLIC_* variables)
    GROQ_API_KEY: str = ""
    GROQ_MODEL: str = "openai/gpt-oss-20b"
    GROQ_TIMEOUT_SECONDS: float = 30.0

    OPENROUTER_API_KEY: str = ""
    OPENROUTER_MODEL: str = "openrouter/free"

    # Google AI Studio (Gemini) — free tier, OpenAI-compatible endpoint
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    AI_CACHE_TTL_SECONDS: int = 900
    AI_CACHE_ENABLED: bool = True

    # CORS
    CORS_ORIGINS: str = "http://localhost:3000,http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000,https://resume-iq-sigma-rouge.vercel.app"

    model_config = SettingsConfigDict(
        env_file=ENV_PATH if ENV_PATH.exists() else None,
        env_file_encoding="utf-8",
        extra="ignore"
    )

    @property
    def is_prod(self) -> bool:
        return self.APP_ENV.lower() == "production"

    @property
    def cors_origin_list(self) -> List[str]:
        origins = [origin.strip().rstrip("/") for origin in self.CORS_ORIGINS.split(",") if origin.strip()]
        if self.is_prod:
            return [origin for origin in origins if origin.startswith("https://")]
        return origins

    def validate_runtime(self) -> None:
        if self.is_prod and (self.JWT_SECRET == "dev-secret-key-change-in-production-min-32-chars" or len(self.JWT_SECRET) < 32):
            raise RuntimeError("JWT_SECRET must be a unique value of at least 32 characters in production.")
        if self.is_prod and "*" in self.cors_origin_list:
            raise RuntimeError("CORS_ORIGINS cannot contain '*' when credentials are enabled.")
        if self.is_prod and not self.cors_origin_list:
            raise RuntimeError("CORS_ORIGINS must contain at least one HTTPS origin in production.")
        if self.STORAGE_BACKEND not in {"local", "database"} or (self.is_prod and self.STORAGE_BACKEND == "local"):
            raise RuntimeError("Use STORAGE_BACKEND=database in production.")
        if self.is_prod and not self.DATABASE_URL.startswith(("postgres://", "postgresql://")):
            raise RuntimeError("Production requires PostgreSQL.")
        if self.GROQ_MODEL not in ("openai/gpt-oss-20b", "openai/gpt-oss-120b"):
            raise RuntimeError("Unsupported Groq model.")
        if self.OPENROUTER_MODEL != "openrouter/free" and not self.OPENROUTER_MODEL.endswith(":free"):
            raise RuntimeError("Use a free OpenRouter model.")


settings = Settings()
settings.validate_runtime()
