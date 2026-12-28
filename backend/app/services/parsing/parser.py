"""
ResumeIQ — Unified Resume Document Parser
Parses PDF, DOCX, and TXT files into raw text and structured metadata.
Validates file magic bytes and extracts layout signals.
"""

import os
import io
import zipfile
import re
from typing import Dict, Any, Tuple
from pypdf import PdfReader
import docx

from .section_extractor import extract_sections

def validate_file_signature(content_bytes: bytes, ext: str):
    """Validate file magic bytes to avoid extension spoofing."""
    if ext == ".pdf":
        if not content_bytes.startswith(b"%PDF-"):
            raise ValueError("Invalid PDF file signature. The file appears to be corrupted or renamed.")
    elif ext == ".docx":
        if len(content_bytes) < 4 or content_bytes[:4] != b"PK\x03\x04":
            raise ValueError("Invalid DOCX file signature. Please upload a valid Word (.docx) document.")
        with zipfile.ZipFile(io.BytesIO(content_bytes)) as archive:
            if "word/document.xml" not in archive.namelist() or sum(f.file_size for f in archive.infolist()) > 40 * 1024**2:
                raise ValueError("Invalid or oversized Word archive.")
    elif ext == ".doc":
        raise ValueError("Legacy binary .doc files are not supported. Please save your file as .docx or .pdf.")

def detect_header_footer_contact(lines: list) -> bool:
    """Detect if email or phone is solely present in header or footer lines."""
    email_regex = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
    phone_regex = re.compile(r"(\+?\d[\d\s\-().]{7,}\d)")

    header_lines = " ".join(lines[:3])
    footer_lines = " ".join(lines[-3:])

    has_footer = bool(email_regex.search(footer_lines) or phone_regex.search(footer_lines))
    has_header = bool(email_regex.search(header_lines) or phone_regex.search(header_lines))

    return has_footer and not has_header

def parse_pdf_bytes(content_bytes: bytes) -> Tuple[str, Dict[str, Any]]:
    """Extract raw text and layout signals from PDF bytes."""
    reader = PdfReader(io.BytesIO(content_bytes))
    page_count = len(reader.pages)
    if page_count > 60:
        raise ValueError("Too many pages")
    text_chunks = []
    has_ghost_text = False

    def visitor_check_ghost(text, cm, tm, font_dict, font_size):
        nonlocal has_ghost_text
        if font_size is not None and 0 < font_size < 4.0 and text and len(text.strip()) > 1:
            has_ghost_text = True

    for page in reader.pages:
        try:
            page.extract_text(visitor_text=visitor_check_ghost)
        except Exception:
            pass
        page_text = page.extract_text(extraction_mode="layout") or ""
        lines = page_text.strip().splitlines()
        while lines and re.fullmatch(r"(?:page\s*)?\d+(?:\s*(?:of|/)\s*\d+)?", lines[-1].strip(), re.I):
            lines.pop()
        if lines:
            text_chunks.append(lines)

    # Retain the first occurrence of repeated contact details.
    if len(text_chunks) > 1:
        for edge in (0, -1):
            repeated = {page[edge].strip() for page in text_chunks if len(page) > 1}
            if len(repeated) == 1:
                for page in text_chunks[1:]:
                    if len(page) > 1 and page[edge].strip() in repeated:
                        page.pop(edge)
    raw_text = "\n".join("\n".join(page) for page in text_chunks).strip()
    lines = raw_text.split("\n")
    short_line_ratio = len([l for l in lines if 0 < len(l.strip()) < 30]) / max(len(lines), 1)

    layout_meta = {
        "format": "pdf",
        "pageCount": page_count,
        "hasColumns": short_line_ratio > 0.5,
        "hasImages": len(raw_text) < 100 and page_count > 0,
        "contactInHeaderFooter": detect_header_footer_contact(lines),
        "hasNonStandardFonts": False,
        "hasMultiColumnTables": "\t\t" in raw_text or "   |   " in raw_text,
        "hasGhostText": has_ghost_text,
    }

    return raw_text, layout_meta

def parse_docx_bytes(content_bytes: bytes) -> Tuple[str, Dict[str, Any]]:
    """Extract raw text and layout signals from DOCX bytes."""
    doc = docx.Document(io.BytesIO(content_bytes))
    paragraphs = []
    has_tables = bool(doc.tables)
    for block in doc.iter_inner_content():
        if isinstance(block, docx.table.Table):
            for row in block.rows:
                paragraphs.append(" | ".join(cell.text for cell in row.cells))
        else:
            paragraphs.append(block.text)

    # Check ghost text runs
    has_ghost_text = False
    for p in doc.paragraphs:
        for r in p.runs:
            if r.font.size and hasattr(r.font.size, "pt") and r.font.size.pt < 4.0 and len(r.text.strip()) > 1:
                has_ghost_text = True
                break
            if r.font.color and r.font.color.rgb and str(r.font.color.rgb).upper() in ["FFFFFF", "FFF"] and len(r.text.strip()) > 1:
                has_ghost_text = True
                break
        if has_ghost_text:
            break

    all_text = "\n".join(paragraphs).strip()
    layout_meta = {
        "format": "docx",
        "hasColumns": False,
        "hasImages": False,
        "hasMultiColumnTables": has_tables,
        "contactInHeaderFooter": False,
        "hasNonStandardFonts": False,
        "pageCount": max(1, len(all_text.split()) // 350),
        "hasGhostText": has_ghost_text,
    }

    return all_text, layout_meta

def parse_resume_file(file_path: str, original_name: str) -> Dict[str, Any]:
    """Parse resume from disk into rawText and structured section data."""
    with open(file_path, "rb") as f:
        return parse_resume_bytes(f.read(10 * 1024**2 + 1), original_name)


def parse_resume_bytes(content_bytes, original_name):
    if len(content_bytes) > 10 * 1024**2:
        raise ValueError("File exceeds 10 MB.")
    ext = os.path.splitext(original_name)[1].lower()
    if ext not in [".pdf", ".docx", ".txt"]:
        raise ValueError(f"Unsupported file format: {ext}. Only PDF, DOCX, and TXT are supported.")


    if len(content_bytes) == 0:
        raise ValueError("Uploaded file is empty (0 bytes).")

    validate_file_signature(content_bytes, ext)

    if ext == ".pdf":
        raw_text, layout_meta = parse_pdf_bytes(content_bytes)
    elif ext == ".docx":
        raw_text, layout_meta = parse_docx_bytes(content_bytes)
    else:  # .txt
        raw_text = content_bytes.decode("utf-8-sig")
        layout_meta = {
            "format": "txt",
            "hasColumns": False,
            "hasImages": False,
            "hasMultiColumnTables": False,
            "pageCount": 1,
            "hasGhostText": False,
        }

    if re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", raw_text):
        raise ValueError("Unexpected binary content.")
    layout_meta["truncated"] = len(raw_text.strip()) > 12000
    trimmed = raw_text.strip()[:12000]
    word_count = len(trimmed.split())
    if word_count < 10:
        raise ValueError("Could not extract readable text from document. The file may be image-only, protected, or empty.")

    sections = extract_sections(trimmed)

    return {
        "rawText": trimmed,
        "structured": {
            "sections": sections,
            "layout": layout_meta,
            "wordCount": word_count,
            "lineCount": len(trimmed.split("\n")),
        }
    }
