# DocWise Production Deployment Guide — Launch Runbook (target: 30 Nov 2026)

This is the single source of truth for deploying DocWise. Every variable and
route below was checked against the code (`backend/src/config/env.ts`,
`backend/src/app.ts`, `frontend/src/lib/apiConfig.ts`).

```
frontend/  Next.js 15            → Vercel          (Root Directory: frontend)
backend/   Fastify API + worker  → Railway         (Root Directory: backend, uses backend/railway.json)
Postgres   Prisma                → Railway Postgres / Neon / Supabase
Redis      BullMQ queue          → Railway Redis / Upstash
Pinecone   vectors               → Pinecone (index dimension 1536, metric cosine)
S3         uploaded files        → AWS S3 / Cloudflare R2
Email      verification + reset  → Resend
```

The backend is a long-running process (BullMQ worker, OCR, webhooks), so it
cannot run on Vercel serverless.

---

## 0. The one decision to make first: domains

The refresh cookie is `httpOnly`, `Secure`, `SameSite=strict`. The frontend
and API **must share one registrable domain**, e.g.

- `app.yourdomain.com` → Vercel
- `api.yourdomain.com` → Railway

**No domain yet?** You can launch on the free `*.vercel.app` + `*.up.railway.app`
addresses. Set these three extra Vercel variables and auth calls are proxied
through the Vercel app, so the cookie stays first-party and reloads keep the
user logged in (uploads and chat still go straight to Railway):

| Vercel variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://<your-backend>.up.railway.app` |
| `NEXT_PUBLIC_AUTH_VIA_PROXY` | `true` |
| `BACKEND_URL` | `https://<your-backend>.up.railway.app` (same as above) |

On Railway set `FRONTEND_URL` and `CORS_ORIGINS` to `https://<your-app>.vercel.app`.
Email links will use the `vercel.app` address, and email must still be sent from a
domain verified in Resend (Resend's test sender only delivers to your own address).
When you later add a domain, remove `NEXT_PUBLIC_AUTH_VIA_PROXY` and `BACKEND_URL`,
point `NEXT_PUBLIC_API_URL` at `https://api.yourdomain.com`, and redeploy.

---

## 1. Accounts and keys to collect (do this first, it has the most lead time)

| Service | What you need | Required? |
|---|---|---|
| Anthropic | `ANTHROPIC_API_KEY` | Yes: chat answers |
| OpenAI | `OPENAI_API_KEY` (embeddings, `text-embedding-3-small`) | Yes, with the default `EMBEDDING_PROVIDER=openai` |
| Pinecone | `PINECONE_API_KEY`, and an index with **dimension 1536** | Yes |
| S3 / R2 | endpoint, access key, secret, bucket | Yes |
| Email: Brevo **or** Resend | Brevo: `BREVO_API_KEY` + a **verified single sender** for `EMAIL_FROM` (no domain needed). Resend: `RESEND_API_KEY` + a **verified domain** (its `onboarding@resend.dev` test sender only reaches your own inbox) | Yes: users must verify email before they can upload or chat |
| Cohere | `COHERE_API_KEY` | Optional: reranking; falls back to vector order without it |
| NMI | `NMI_PRIVATE_API_KEY`, `NMI_WEBHOOK_SECRET`, Collect.js key | Only if paid plans are live on day 1 |
| Sentry | `SENTRY_DSN` | Recommended: backend errors are reported when set |
| Railway | project + `RAILWAY_TOKEN` GitHub secret | Yes |
| Vercel | project linked to the GitHub repo | Yes |

### Starting on free AI tiers

Anthropic and OpenAI have no free API tier. To start at no cost, point chat
and embeddings at an OpenAI-compatible host with a free tier (e.g. Google
Gemini; Groq for chat only). Free tiers are rate-limited (sometimes to a few
requests per minute or day), their terms change often, and some let the
provider use submitted content to improve its models — check the provider's
current limits and terms before putting real users' documents through them.

```env
LLM_PROVIDER=openai
LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/   # Gemini; Groq: https://api.groq.com/openai/v1
LLM_API_KEY=<provider key>
LLM_MODEL=<a chat model from the provider's model list>

EMBEDDING_PROVIDER=openai
OPENAI_API_KEY=<provider key>
OPENAI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
OPENAI_EMBEDDING_MODEL=<an embedding model from the provider's model list>
OPENAI_EMBEDDING_DIMENSIONS=768        # create the Pinecone index with this same dimension
```

Switching later to paid Anthropic/OpenAI is a settings change: set
`LLM_PROVIDER=anthropic` and the Anthropic key. Changing the embedding model or
dimension means a new Pinecone index and re-uploading documents.

---

## 2. Backend → Railway

1. New Railway project → **Deploy from GitHub repo** → set the service's
   **Root Directory to `backend`**. Name the service `docwise-backend` (the
   GitHub workflow deploys to that name).
2. Add **Postgres** and **Redis** plugins to the same project.
3. `backend/railway.json` already sets:
   - build: the malware check (`scripts/check-integrity.mjs --walk`), then `npm run build` (runs `prisma generate && tsc`). If the check fails, the deploy stops and the previous version stays live
   - start: `npm run start:prod` (runs `prisma migrate deploy`, then starts the server)
   - health check: `GET /healthz`
4. Set the environment variables:

```env
NODE_ENV=production
# PORT is injected by Railway — do not set it.

DATABASE_URL=${{Postgres.DATABASE_URL}}
REDIS_URL=${{Redis.REDIS_URL}}

FRONTEND_URL=https://app.yourdomain.com
BACKEND_PUBLIC_URL=https://api.yourdomain.com
CORS_ORIGINS=https://app.yourdomain.com

JWT_ACCESS_SECRET=<openssl rand -hex 48>
JWT_REFRESH_SECRET=<a different openssl rand -hex 48>

S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com   # or https://s3.<region>.amazonaws.com
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
S3_BUCKET_NAME=docwise-prod
S3_REGION=auto                                           # or your AWS region

PINECONE_API_KEY=...
PINECONE_INDEX=docwise-prod

ANTHROPIC_API_KEY=...
ANTHROPIC_MODEL=claude-sonnet-5        # optional; claude-sonnet-5-5 is the newer Sonnet at the same price
EMBEDDING_PROVIDER=openai
OPENAI_API_KEY=...
COHERE_API_KEY=...                     # optional

RESEND_API_KEY=re_...                  # sent via Resend SMTP; or set SMTP_HOST/PORT/USER/PASS/SECURE instead
EMAIL_FROM=DocWise <noreply@yourdomain.com>   # must be on a domain verified in Resend

SENTRY_DSN=...                         # optional

# Billing (only if live on day 1)
NMI_PRIVATE_API_KEY=...
NMI_WEBHOOK_SECRET=...
NMI_PLAN_STARTER=STARTER
NMI_PLAN_PRO=PRO
```

5. Settings → Networking → add the custom domain `api.yourdomain.com` and create the CNAME it shows you.
6. Check: `https://api.yourdomain.com/healthz` → `{"ok":true}` and `/readyz` → `{"ok":true}` (the database is reachable).

---

### File storage: allow the app to read files

The PDF viewer reads files straight from the bucket, so the bucket must allow the
app's address. In R2 or S3 → bucket → CORS policy:

```json
[{ "AllowedOrigins": ["https://app.yourdomain.com"], "AllowedMethods": ["GET", "HEAD"], "AllowedHeaders": ["*"], "ExposeHeaders": ["Accept-Ranges", "Content-Range", "Content-Length"] }]
```

### Separate worker (optional)

The API also processes documents. If large files start to slow the site down, move
that work to its own service:

1. In the same Railway project, add a second service from this repo with **Root Directory
   `backend`** and **Config file** `/backend/railway.worker.json`.
2. Give it the same variables as the API.
3. When it is running, set `RUN_WORKER=false` on the API.

---

## 3. Frontend → Vercel

1. Import the repo → **Root Directory: `frontend`** (framework auto-detected as Next.js). `frontend/vercel.json` runs the same malware check before the build; leave the Build Command in the dashboard on its default.
2. Environment variables (Production + Preview), then **redeploy**, because `NEXT_PUBLIC_*` values are baked in at build time:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://api.yourdomain.com` (the origin; a trailing `/api` is also accepted) |
| `NEXT_PUBLIC_NMI_COLLECT_JS_KEY` | NMI public key (only if billing is live) |
| `NEXT_PUBLIC_SENTRY_DSN` | Optional: browser error reporting |
| `NEXT_PUBLIC_COMPANY_NAME`, `NEXT_PUBLIC_SUPPORT_EMAIL`, `NEXT_PUBLIC_GOVERNING_LAW` | Shown on `/privacy` and `/terms`. Set these, and have the pages reviewed for your jurisdiction. |

3. Add the custom domain `app.yourdomain.com`.

---

## 4. Post-deploy wiring

- NMI webhook (if billing is live): `https://api.yourdomain.com/api/webhooks/nmi`, with signing secret = `NMI_WEBHOOK_SECRET`.
- Create your admin account: register and verify through the UI, then promote that user. Either run `node create-admin.js you@yourdomain.com` from `backend/` with `DATABASE_URL` set to production (Railway: `railway run node create-admin.js you@yourdomain.com`), or run this SQL:
  `UPDATE "User" SET role = 'ADMIN' WHERE email = 'you@yourdomain.com';`
- GitHub → Settings → Secrets → `RAILWAY_TOKEN`, so pushes to `main` redeploy the backend (`.github/workflows/main.yml`).

---

## 5. Launch-day smoke test (about 10 minutes, on the real domain)

```text
[ ] https://app.yourdomain.com loads
[ ] Register → verification email arrives (check spam) → link opens /verify-email → lands on /dashboard
[ ] Yellow "verify your email" banner is gone
[ ] Hard-reload /chat → still logged in (proves the cookie/domain setup)
[ ] Upload a PDF → status reaches READY
[ ] "Try sample documents" → ask a question → answer streams, with citations
[ ] Click a citation → PDF opens at the highlighted passage
[ ] /compare on two ready docs returns differences
[ ] Logout → login works
[ ] (billing) NMI test subscription → plan updates
[ ] (Sentry) a test error shows up
```

`SMOKE_BASE_URL=https://api.yourdomain.com npm run smoke:e2e` (repo root) checks `/healthz` and that login rejects bad credentials.

---

## 6. Rollback

1. Railway → service → Deployments → **Redeploy** the previous healthy deployment. Vercel → Deployments → previous → **Promote to Production**.
2. Prisma migrations only add things in this release; rolling back the app does not require rolling back the database. Take a Postgres snapshot before the first production migrate anyway.
3. Re-run the smoke checks in §5 (`/healthz`, login, one document question).
4. Record what happened in `docs/NOTES.md`.

---

## 7. Suggested schedule to 30 Nov

| Day | Work |
|---|---|
| Wed 25 | Security clean-up (`LAUNCH_TASKS.md` §0); buy/choose the domain; create the Anthropic, OpenAI, Pinecone, S3/R2, Resend and Sentry accounts; start Resend domain verification (DNS) |
| Thu 26 | Railway backend + Postgres + Redis (`/healthz` and `/readyz` green); Vercel frontend; custom domains |
| Fri 27 | Run the full §5 smoke test; fix what it finds; decide whether NMI billing is in or out for day 1 |
| Sat 28 | Upload 10–20 real documents of your own; check answer quality and speed |
| Sun 29 | Freeze code; final smoke test; snapshot the database |
| Mon 30 | Launch 🚀 and watch Sentry and Railway logs for the first hours |

## Live end-to-end test

`scripts/e2e-live.mjs` drives the deployed site in a real browser: sign in, open a document, ask a question and check that the answer streams in. It fails on any API error, CORS block or crashed page.

- Run it locally: `E2E_EMAIL=... E2E_PASSWORD=... npm run e2e:live`
- On GitHub it runs after every push to `main` (after a 5-minute wait for deploys), daily, and on demand (Actions → Live E2E → Run workflow).
- Add the repository secrets `E2E_EMAIL` and `E2E_PASSWORD`: a verified test account with at least one READY document. Each run asks one question, so give that account a paid plan in Admin → Users.
- A failure uploads `e2e-failure.png` as a workflow artifact.
