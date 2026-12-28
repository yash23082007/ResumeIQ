# ResumeIQ v1 change plan

Reuse all seven existing application tables. Alembic owns schema changes and its revision marker. No additional application framework. The requested six Python ML modules and semanticEmbedder.js, their direct dependencies and tracked uploads, caches, databases and reports are already absent. Preserve the ignored development data. See INVENTORY.txt for exact paths.

## HTTP contract

One prefix, /api/v1. Cookie or bearer auth except status, public review, auth entry and public utilities. All resume and version IDs are owner scoped.

- GET /providers returns provider name, model and observed status. Optional X-Groq-Key overrides the provider for this request only.
- POST /resumes multipart file (PDF, DOCX or UTF-8 TXT up to 10 MiB), optional parentResumeId. GET /resumes/{id} includes rawText, version, versionGroupId. POST /resumes/{id}/corrections with rawText creates a new source version.
- POST /resumes/{id}/roast and /improve return items or suggestions plus provider, model, latency_ms and cached. POST /improve/apply under that ID accepts edits and creates a revision. GET /versions lists the group. GET /export/{pdf|docx|txt} downloads that ID.
- POST /resumes/{id}/interview/questions accepts optional jobDescription or jobDescriptionId. POST /interview/feedback under that ID takes question, competency, answer and optional jobDescription.
- POST /share/resume/{id} takes expiresInHours. GET /public/review/{token} is read-only. DELETE /share/{token} revokes.
- 400 invalid document or edits, 401 session required, 404 missing or unowned, 413 too large, 422 schema error, 429 local limit, 503 provider failure.
