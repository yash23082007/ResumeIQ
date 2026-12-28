"""Bound multipart input before Starlette spools the file."""
from fastapi import HTTPException
from fastapi.responses import JSONResponse


class UploadLimit:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"].rstrip("/") != "/api/v1/resumes" or scope["method"] != "POST":
            return await self.app(scope, receive, send)
        remaining = 10 * 1024**2 + 65536  # multipart headers, filename and label
        length = dict(scope["headers"]).get(b"content-length", b"")
        if length.isdigit() and int(length) > remaining:
            return await JSONResponse({"detail": "File exceeds 10 MB."}, 413)(scope, receive, send)

        async def bounded():
            nonlocal remaining
            message = await receive()
            remaining -= len(message.get("body", b""))
            if remaining < 0:
                raise HTTPException(413, "File exceeds 10 MB.")
            return message

        await self.app(scope, bounded, send)
