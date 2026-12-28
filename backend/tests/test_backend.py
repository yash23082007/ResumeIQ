"""
ResumeIQ — Backend Test Suite
Updated for zero-ML external LLM architecture.
"""

import os
from unittest import mock

import pytest
from fastapi.testclient import TestClient

from backend.app.main import app
from backend.app.services.parsing.section_extractor import extract_sections
from backend.app.services.analysis.ats_checker import check_ats_compatibility, simulate_ats
from backend.app.services.analysis.verb_scorer import score_all_bullets
from backend.app.services.analysis.readability import analyze_readability
from backend.app.services.analysis.bias_detector import detect_bias

client = TestClient(app)

SAMPLE_RESUME_TEXT = """
Alex Morgan
alex.morgan@example.com | (555) 123-4567 | linkedin.com/in/alexmorgan | github.com/alexmorgan

SUMMARY
Results-driven Senior Full Stack Software Engineer with 6+ years of experience designing scalable microservices, high-performance web applications, and cloud infrastructure.

EXPERIENCE
TechCorp Solutions | Senior Software Engineer
2021 - Present
• Spearheaded architecture of high-throughput FastAPI and React microservices, reducing latency by 45% for 500,000 daily users.
• Managed relational PostgreSQL databases and optimized indexing, accelerating query response times by 60%.
• Responsible for testing software features and fixing bugs in legacy systems.
• Worked on deployment pipelines and containerization with Docker and Kubernetes.

StartupHub | Full Stack Developer
2018 - 2021
• Developed responsive user interfaces in React and Next.js, elevating customer engagement metrics by 35%.
• Assisted with database migration and API maintenance across cross-functional teams.

SKILLS
Programming Languages: Python, JavaScript, TypeScript, SQL
Frameworks & Libraries: FastAPI, React, Next.js, Node.js, Express, TailwindCSS
Tools & Cloud: PostgreSQL, MongoDB, Redis, Docker, Kubernetes, AWS, Git, CI/CD

EDUCATION
Bachelor of Science in Computer Science
University of California, Berkeley (2018)
"""

SAMPLE_JD_TEXT = """
Senior Full Stack Engineer
Tech Innovations Inc.

We are looking for a Senior Full Stack Engineer to join our core product team.
Responsibilities:
- Build and maintain high-performance microservices in Python (FastAPI/Django) and modern web applications in React/Next.js.
- Optimize database queries and schema design in PostgreSQL and Redis.
- Collaborate with cross-functional engineering teams and implement automated CI/CD pipelines in AWS and Docker.

Requirements:
- 5+ years of experience with Python, React, Next.js, and TypeScript.
- Strong knowledge of PostgreSQL, REST APIs, and Docker/Kubernetes.
- Experience with unit testing, automated deployments, and scalable architecture.
"""

def test_health_endpoints():
    """Verify live and ready health endpoints."""
    res_live = client.get("/api/v1/health/live")
    assert res_live.status_code == 200
    assert res_live.json()["status"] == "live"

    res_ready = client.get("/api/v1/health/ready")
    assert res_ready.status_code == 200
    data = res_ready.json()
    assert data["status"] == "ready"
    assert data["engine"] == "external-only"

def test_methodology_endpoint():
    """Verify methodology definition."""
    res = client.get("/api/v1/methodology/current")
    assert res.status_code == 200
    assert "scoreDimensions" in res.json()

def test_section_extraction():
    """Test section parsing."""
    sections = extract_sections(SAMPLE_RESUME_TEXT)
    assert "summary" in sections
    assert "experience" in sections
    assert "skills" in sections
    assert "education" in sections

def test_ats_checker():
    """Test ATS compatibility and simulation."""
    sections = extract_sections(SAMPLE_RESUME_TEXT)
    parsed = {
        "sections": sections,
        "layout": {"hasMultiColumnTables": False, "hasImages": False, "pageCount": 1, "hasGhostText": False},
        "wordCount": len(SAMPLE_RESUME_TEXT.split()),
    }
    ats_res = check_ats_compatibility(parsed)
    assert ats_res["score"] >= 80

    sim_res = simulate_ats(parsed)
    assert len(sim_res["results"]) > 0

def test_verb_scoring():
    """Test action verb impact scoring."""
    sections = extract_sections(SAMPLE_RESUME_TEXT)
    parsed = {"sections": sections}
    verb_res = score_all_bullets(parsed)
    assert verb_res["score"] > 0

def test_readability_and_bias():
    """Test readability and bias detection."""
    readability = analyze_readability(SAMPLE_RESUME_TEXT)
    assert readability["score"] > 50

    bias = detect_bias(SAMPLE_RESUME_TEXT)
    assert bias["score"] >= 80

def test_auth_and_resume_lifecycle():
    """End-to-end test of user registration, login, resume upload, and analysis."""
    # 1. Register
    import os
    email = f"test_user_{os.urandom(4).hex()}@example.com"
    password = "SecurePassword123!"

    reg_res = client.post("/api/v1/auth/register", json={"email": email, "password": password})
    assert reg_res.status_code == 201
    token = reg_res.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 2. Get Me
    me_res = client.get("/api/v1/auth/me", headers=headers)
    assert me_res.status_code == 200
    assert me_res.json()["user"]["email"] == email

    # 3. Create Job Description
    jd_res = client.post(
        "/api/v1/job-descriptions",
        json={"title": "Senior Full Stack Engineer", "company": "Tech Corp", "rawText": SAMPLE_JD_TEXT},
        headers=headers
    )
    assert jd_res.status_code == 201
    jd_id = jd_res.json()["id"]

    # 4. Upload Resume (.txt)
    files = {"file": ("sample_resume.txt", SAMPLE_RESUME_TEXT.encode("utf-8"), "text/plain")}
    data = {"label": "Primary Resume"}
    upload_res = client.post("/api/v1/resumes", files=files, data=data, headers=headers)
    assert upload_res.status_code == 201
    resume_id = upload_res.json()["id"]

    # 5. Trigger Full Analysis
    analyze_res = client.post(
        f"/api/v1/resumes/{resume_id}/analyze",
        json={"jobDescriptionId": jd_id},
        headers=headers
    )
    assert analyze_res.status_code == 202
    analysis_id = analyze_res.json()["analysisId"]

    # 6. Fetch Analysis (status might be queued or completed depending on if background tasks run in test client)
    analysis_poll = client.get(f"/api/v1/analyses/{analysis_id}", headers=headers)
    assert analysis_poll.status_code == 200

    # 7. Heatmap
    heatmap_res = client.get(f"/api/v1/resumes/{resume_id}/heatmap", headers=headers)
    assert heatmap_res.status_code == 200

    # 8. Public ATS check
    pub_res = client.post("/api/v1/public/ats-check", json={"text": SAMPLE_RESUME_TEXT})
    assert pub_res.status_code == 200
    assert pub_res.json()["status"] == "success"

    # 9. Proof-of-Work Verification (mocked — no live external HTTP in tests)
    fake_pow = {
        "verifiedCount": 0,
        "totalCount": 3,
        "profiles": [
            {"platform": "GitHub", "handle": "gh-mock-user", "status": "unverified", "reason": "handle not found on public API"},
            {"platform": "Codeforces", "handle": "cf-mock-user", "status": "unverified", "reason": "handle not found on public API"},
            {"platform": "LeetCode", "handle": "lc-mock-user", "status": "unverified", "reason": "handle not found on public API"},
        ],
        "summary": "0 of 3 handles found on public APIs",
    }
    with mock.patch(
        "backend.app.routes.resumes.verify_proof_of_work",
        return_value=fake_pow,
    ):
        pow_res = client.get(f"/api/v1/resumes/{resume_id}/proof-of-work", headers=headers)
    assert pow_res.status_code == 200
    pow_data = pow_res.json()
    assert "verifiedCount" in pow_data
    # Honest handle-check output: no trustScore / hasProofOfWork / verified claims
    for prof in pow_data["profiles"]:
        assert prof["status"] in ("verified", "unverified")
    assert "trustScore" not in pow_data
    assert "hasProofOfWork" not in pow_data
    assert pow_data["verifiedCount"] == 0
