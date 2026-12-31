# ResumeIQ

ResumeIQ helps you review a resume, decide which edits to keep, and practice for an interview. The React interface runs on Next.js. FastAPI handles accounts, document parsing, external provider requests, and revision history.

**No model runs in the browser or on the application server.** The signed-out sample uses labeled examples. Private PDF review and skill matching use browser rules. Improve can supplement sparse suggestions with source-checked wording rules. AI feedback comes from free-tier external APIs — Groq first, then Google Gemini, then OpenRouter — or a Groq key you supply yourself (BYOK). You can upload, correct, and export a resume without any API key.

| Mode | What you get | What the server checks |
| --- | --- | --- |
| Roast My Resume | A ranked review with a filter for each severity and a link back to each passage | Each quote occurs verbatim in the submitted text |
| Improve My Resume | Before-and-after edits you can accept or reject individually | Each replacement has a unique source span, avoids overlaps, and passes the numeric claim check |
| AI Interview | Three questions, structured coaching and a downloadable scorecard | Question evidence occurs in the resume or job description and quoted answer evidence occurs in your answer |

## Try it locally

Use Python 3.11+ and Node.js 22 or 24. Run the commands from the repository root. The examples use PowerShell.

### 1. Start the API

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend/requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Set `JWT_SECRET` in the root `.env` to the generated value. For feedback, add a free-tier `GROQ_API_KEY` (or `GEMINI_API_KEY` / `OPENROUTER_API_KEY`) or enter a personal Groq key in **Provider settings** in the browser. Keep keys out of source control.

For a fresh database, run the following commands. For an existing database, read [Upgrading](#upgrading) first.

```powershell
python -m alembic -c backend/alembic.ini upgrade head
python -m uvicorn backend.app.main:app --port 8000 --no-access-log
```

Check [readiness](http://localhost:8000/api/v1/health/ready) and [provider status](http://localhost:8000/api/v1/providers). Interactive [API docs](http://localhost:8000/docs) are available in development.

### 2. Start the web app

In another terminal, run the following from the repository root.

```powershell
Set-Location frontend
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Choose [sample_resume.txt](sample_resume.txt) or drop a text-based PDF, DOCX, or UTF-8 TXT file onto the desk. Signed-out PDFs are parsed locally. Sign in to upload and save versions. Check the extracted text before choosing a mode and submitting it.

### 3. Review and export

- Open **Human vs. ATS** to compare evidence with extracted text. Missing skills jump to a possible passage for manual review. The skill list is a finite dictionary and adjacent terms can be related without being equivalent.
- In Improve, use **Export resume** for the current draft including accepted edits. Copy LaTeX targets XeLaTeX. The dashboard downloads saved versions. Default pins one specific version to the first card. Delete removes only the named version.
- The desk score averages five text heuristics. Ownership counts action-led bullets, clarity checks length and weak openings, metrics counts numeric evidence, impact looks for outcome wording, and ATS checks for email, phone and standard sections. These estimates are separate from background analyses.
- The interview offers two minutes per answer or a five-minute challenge. The PNG omits names, resume details and answers.
- Review URLs restore the document and session work in the same tab. Saved resumes require the owning account. A fresh session requires confirmation before sending text to AI. Close the tab or sign out to clear temporary work.


- The file limit is 10 MiB. The parser keeps up to 12,000 characters. Scanned images need a text layer. Check columns and page boundaries after extraction.
- Saving corrections or applying accepted edits creates a new version. Use **My resumes** to reopen an earlier one.
- Replace `[ADD REAL METRIC]` with a result you can substantiate. Check every claim yourself. Matching quotes and checking numbers cannot establish that a recommendation is true.
- PDF, DOCX, and TXT exports follow the extracted text and section order. Fonts, columns, images, and page breaks can differ from the original. TXT preserves the saved text directly.

## Configuration

The API reads the root `.env` and environment variables. Relative SQLite and upload paths resolve from the process working directory. Run migrations and the API from the same directory.

| Variable | Purpose |
| --- | --- |
| `APP_ENV`, `APP_DEBUG` | Set to `production` and `false` on Render |
| `DATABASE_URL` | SQLite for development, PostgreSQL in production |
| `JWT_SECRET`, `JWT_EXPIRATION_MINUTES` | Unique signing secret of at least 32 characters and session lifetime, default 1,440 minutes |
| `CORS_ORIGINS` | Comma-separated trusted frontend origins, including scheme and port. Use HTTPS in production |
| `STORAGE_BACKEND`, `UPLOAD_DIR` | `local` mirrors text to a development directory. `database` stores text in the existing resume row without a filesystem copy |
| `GROQ_API_KEY`, `GROQ_MODEL` | Free account with `openai/gpt-oss-20b` or `openai/gpt-oss-120b` |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Free AI Studio key with `gemini-2.5-flash` (OpenAI-compatible endpoint) |
| `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` | Optional fallback using `openrouter/free` or a model ending in `:free` |
| `GROQ_TIMEOUT_SECONDS` | HTTP timeout per provider attempt, default 30 seconds |
| `AI_CACHE_ENABLED`, `AI_CACHE_TTL_SECONDS` | In-process response cache, enabled by default for 900 seconds |
| `NEXT_PUBLIC_API_URL` | Optional frontend build variable for the API origin only, without `/api/v1`. Never put a secret here |
| `BACKEND_ORIGIN` | Next.js rewrite target when the public API URL is empty. Defaults to `http://127.0.0.1:8000` |

### Free limits and failures

Use free accounts only. ResumeIQ cannot inspect your billing plan. The [Groq free-tier table](https://console.groq.com/docs/rate-limits) lists 10 requests per minute, 100 requests per day, 8,000 tokens per minute, and 200,000 tokens per day for GPT-OSS 20B. Check your [organization limits](https://console.groq.com/settings/organization/limits) before rollout. Gemini free tier limits are listed in [AI Studio](https://aistudio.google.com) and change over time. [OpenRouter free variants](https://openrouter.ai/collections/free-models) have a baseline of 20 requests per minute and 50 per day. Quotas can change.

Requests try Groq first, then Gemini, then OpenRouter. Status reflects configured keys and recent failures. Availability does not guarantee remaining quota. A personal Groq key overrides the server providers for that request. The server backs off on temporary failures and can retry invalid structured output once. Retries and fallbacks can consume additional quota.

| Symptom | What to check |
| --- | --- |
| 401 after signing in | Check cookie settings, HTTPS, and the frontend origin. Prefer a same-origin proxy if third-party cookies are blocked |
| 413 on upload | Reduce the file size and check reverse proxy body limits |
| 429 | Wait for the local rate limit to reset |
| 503 on feedback | Check provider status, model access, and free allowance. Retry later or use a personal free key |
| 503 on readiness | Check the database URL, migrations, and storage permissions |

### Privacy and sharing

**Do not upload confidential data.** The API stores extracted text, parsed sections, and revisions under your account. When you request feedback, Groq or the configured OpenRouter route receives resume text and relevant job descriptions, questions, and answers. If Groq is unavailable, Google Gemini (AI Studio) may receive the same request, and OpenRouter may route requests to another model host. Provider retention policies apply. Optional profile checks send handles to GitHub, Codeforces, or LeetCode and establish only that a matching profile exists.

Provider responses can contain excerpts. The bounded cache uses SHA-256 keys and expires entries on access. Disable it for sensitive deployments. Browser-entered keys stay in page memory and travel to the backend for provider requests. Never log credential headers or request bodies.

Anyone with a share URL can read that version until expiry or revocation. The desk issues 24-hour links. Deleting the version removes its links. Account deletion removes owned records and local text files. Provider records, backups, and previously downloaded copies have separate lifetimes.

## Upgrading

1. Stop writes and back up the database and upload directory together.
2. Run `python -m alembic -c backend/alembic.ini current`. If the database already has a revision, run `upgrade head` using the same configuration.
3. For an unversioned database, compare the seven existing tables with [the baseline](backend/migrations/versions/0001_baseline.py). Only if they match, apart from the analysis fields covered by [0002](backend/migrations/versions/0002_legacy.py), run `python -m alembic -c backend/alembic.ini stamp 0001`. Never stamp an empty database.
4. Run `python -m alembic -c backend/alembic.ini upgrade head`. Revision 0002 hashes existing public tokens. Restore a backup to reverse this change.
5. Verify readiness, sign in, open a saved version, and test a share link before resuming writes.

## Deployment

[render.yaml](render.yaml) defines a free web service and PostgreSQL database, runs migrations before startup, and generates a signing secret. Supply a free Groq key and set the allowed frontend origin. Check the host's current free database lifetime and maintain backups. The blueprint describes deployment configuration, not a verified live deployment.

Build the frontend from `frontend/` with `npm ci` and `npm run build`. Set the API origin before the build. Production enables secure HttpOnly cookies and HSTS and disables Swagger, ReDoc, and the OpenAPI endpoint. Restrict proxy logs because share URLs contain bearer tokens.

### Frontend on Vercel

[vercel.json](frontend/vercel.json) marks the project as Next.js and installs with `npm ci`. Import the `frontend/` directory as a new Vercel project (framework preset: Next.js, build command `npm run build`, output default). Set `BACKEND_ORIGIN` to the deployed HTTPS API origin before building. The browser always uses the same-site `/api/v1` proxy. The older `NEXT_PUBLIC_API_URL` setting still works as a fallback. Add the exact frontend origin to the backend’s `CORS_ORIGINS`. Run migrations through revision 0003 before starting the updated server.

### Optional account services

Set `PUBLIC_APP_URL` to a frontend origin in `CORS_ORIGINS`, with no trailing slash. Only configured options appear on the email sign-in page.

- Recovery uses SMTP over TLS. Set `SMTP_HOST`, `SMTP_PORT` (default 465), `SMTP_FROM`, and the server-side `SMTP_USERNAME` and `SMTP_PASSWORD` as needed. Reset links expire after 15 minutes. Changing a password invalidates earlier sessions.
- Google sign-in uses `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. GitHub uses `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. Register the matching callback at `PUBLIC_APP_URL/api/v1/auth/oauth/google/callback` or `PUBLIC_APP_URL/api/v1/auth/oauth/github/callback`. Keep secrets on the API server. A new provider identity cannot automatically link to an existing email account.
- Production requires HTTPS, PostgreSQL, database storage and a unique signing key. Make sure the API deployment points to this backend revision. Local migrations do not update remote services.

## Verification

```powershell
python -m pytest backend/tests -q
python resumeiq_cli.py sample_resume.txt
Set-Location frontend
npm run lint
npm run build
```

The backend suite uses temporary SQLite storage and disables live provider keys. Its tests exercise upload validation, evidence grounding, the numeric claim guard, provider fallback and caching, revision export, share links, and account deletion. They do not measure hiring outcomes or model quality.

Frontend checks are `npm run lint` and `npm run build` in `frontend/`. The dev dependencies also include Playwright, axe-core, and Lighthouse for manual responsive and accessibility passes; they are not part of `npm run build`.

To run a **live** smoke test with a confirmed free account, run `python backend/smoke.py` from the repository root. It sends synthetic data, prints rate headers and latency, and checks a repeated review for a cache hit. Leave caching enabled for this test.

With a local server running, run `node tests/blueprint.mjs` from `frontend/`. Set `TEST_ORIGIN` for a non-default port. Install Playwright Chromium first if needed.

See the [audit and implementation plan](IMPLEMENTATION.md). All application endpoints use `/api/v1`.
