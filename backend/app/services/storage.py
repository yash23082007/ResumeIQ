"""Text objects live in Resume.rawText. Development can also mirror them to disk."""
import re
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func

from ..config import settings
from ..database import Resume, User
from .parsing.section_extractor import extract_sections


class DatabaseStore:
    def put(self, resume, text):
        resume.rawText = text
        resume.filePath = f"{uuid4()}.txt"

    def delete(self, key):
        # The caller deletes the owning row in the same transaction.
        pass

    def ready(self):
        return True


class LocalStore(DatabaseStore):
    def __init__(self):
        self.root = Path(settings.UPLOAD_DIR).resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def put(self, resume, text):
        super().put(resume, text)
        (self.root / resume.filePath).write_bytes(text.encode())

    def delete(self, key):
        path = self.root / key
        if path.parent.resolve() != self.root or path.is_symlink():
            raise HTTPException(409, "Unsafe stored path.")
        path.unlink(missing_ok=True)

    def ready(self):
        import os
        return os.access(self.root, os.W_OK)


def store():
    return LocalStore() if settings.STORAGE_BACKEND == "local" else DatabaseStore()


def save_version(db, user, text, parent=None, filename=None, label=None, parsed=None):
    if not text.strip() or len(text) > 12000 or re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", text):
        raise HTTPException(400, "Use readable text up to 12,000 characters.")
    # Serialize version allocation on the owner row in PostgreSQL.
    db.query(User).filter_by(id=user.id).with_for_update().one()
    group = (parent.versionGroupId or parent.id) if parent else str(uuid4())
    version = db.query(func.max(Resume.version)).filter_by(userId=user.id, versionGroupId=group).scalar()
    name = re.split(r"[/\\]", filename)[-1][:255] if filename else parent.fileName
    parsed = parsed or dict(sections=extract_sections(text), layout={"format": "txt", "pageCount": 1},
                            wordCount=len(text.split()), lineCount=len(text.splitlines()))
    record = Resume(userId=user.id, fileName=name, label=(label or name)[:255],
                    versionGroupId=group, version=(version or 0) + 1, parsedJson=parsed)
    storage = store()
    storage.put(record, text)
    key = record.filePath
    try:
        db.add(record)
        db.commit()
    except Exception:
        db.rollback()
        storage.delete(key)
        raise
    return dict(id=record.id, version=record.version, versionGroupId=group, fileName=name,
                rawText=text, label=record.label, createdAt=record.createdAt.isoformat(),
                sections=list(parsed["sections"]), truncated=parsed["layout"].get("truncated", False))
