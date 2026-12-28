import os
from pathlib import Path
from tempfile import TemporaryDirectory

from alembic import command
from alembic.config import Config

sandbox = TemporaryDirectory()
root = Path(sandbox.name)
os.environ.update(APP_ENV="test", DATABASE_URL="sqlite:///" + (root / "suite.db").as_posix(),
                  UPLOAD_DIR=str(root / "uploads"), STORAGE_BACKEND="local",
                  GROQ_API_KEY="", GEMINI_API_KEY="", OPENROUTER_API_KEY="", AI_CACHE_ENABLED="true")
command.upgrade(Config(str(Path(__file__).parents[1] / "alembic.ini")), "head")


def pytest_sessionfinish(session, exitstatus):
    from backend.app.database import engine
    from app.database import engine as migrations
    engine.dispose()
    migrations.dispose()
