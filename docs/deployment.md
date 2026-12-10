# NEXUS — Deployment, Operations & Troubleshooting Guide

## 1. Hosting Evaluation & Production Architecture
- **Frontend (`apps/web`) — Vercel (Hobby/Pro):** Native Next.js App Router support, automatic HTTPS, edge CDN, and preview deployments. Security headers configured in `next.config.ts`.
- **Backend (`apps/api`) — Render / Railway / Fly.io (Managed Node.js 22+):** Persistent container supporting graceful `SIGTERM` drain (`10s`), `requestTimeout = 35s`, and in-process workflow execution. Configure `TRUST_PROXY_HOPS` to match your exact hosting topology (e.g., `1` for a single reverse proxy hop, `0` if directly exposed, or `2` if behind Cloudflare + platform proxy) so `express-rate-limit` uses the verified client IP without allowing `X-Forwarded-For` spoofing.
- **Database — Neon / Supabase (Managed PostgreSQL 16):** Free-tier/low-cost managed Postgres with TLS, automated snapshots, and connection pooling. Use a dedicated production database (never dev/test).

## 2. Required Production Environment Variables
### Backend (`apps/api`)
- `NODE_ENV=production`
- `PORT=4000`
- `TRUST_PROXY_HOPS=1` (match exact number of trusted reverse proxies in front of Express)
- `CORS_ORIGIN=https://your-nexus-domain.vercel.app`
- `DATABASE_URL=postgresql://...` (pooled connection string for Express runtime; never dev/test DB)
- `DIRECT_URL=postgresql://...` (direct non-pooled PostgreSQL connection string for `prisma migrate deploy`)
- `AUTH_PROVIDER=clerk` (note: `test` is hard-blocked outside `NODE_ENV=test`)
- `CLERK_SECRET_KEY=sk_live_...`
- `LLM_PROVIDER=gemini`
- `GEMINI_API_KEY=...`
- `GEMINI_MODEL=gemini-2.5-flash`
- `LLM_TIMEOUT_MS=15000`

### Frontend (`apps/web`)
- `NEXT_PUBLIC_API_URL=https://api.your-nexus-domain.com/api/v1`
- `NEXT_PUBLIC_AUTH_PROVIDER=clerk`
- `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_live_...`

## 3. Safe Production Migrations
Always deploy schema migrations before rolling out new API instances:
```bash
pnpm --filter @nexus/api exec prisma migrate deploy
```
Never run `prisma migrate dev` or destructive resets against production.

## 4. Backup & Restoration Verification
### Logical Backup (`pg_dump`)
```bash
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f nexus_backup_$(date +%Y%m%d).dump
```
### Restoration Verification (`pg_restore`)
```bash
createdb nexus_restore_verify
pg_restore --no-owner --no-acl -d nexus_restore_verify nexus_backup_YYYYMMDD.dump
psql nexus_restore_verify -c "\dt"
```

## 5. Health Checks & Troubleshooting
- **Readiness Probe:** `GET /api/v1/health` returns `200` when PostgreSQL responds to `SELECT 1`, or `503` otherwise.
- **`401 UNAUTHORIZED`:** Verify `CLERK_SECRET_KEY` and `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` belong to the same Clerk instance.
- **`502 / 504 AI_PROVIDER_ERROR`:** Check `GEMINI_API_KEY` quota, `GEMINI_MODEL` name, and `LLM_TIMEOUT_MS`.
- **`409 STALE_TARGET`:** Expected optimistic concurrency protection when a record changed after workflow planning; re-interpret the command to refresh target versions.

## 6. Identity Conflict & Failed Workspace Initialization Recovery
### Diagnosing `409 CONFLICT` (`"An account with this email address is already registered to a different user identity."`)
1. Check Render API logs for `"Rejected UserProfile sync: email is already associated with a different Clerk user"` to obtain `clerkUserId` (current JWT `sub`) and `conflictingUserId` (existing `user_profiles.id`).
2. Run read-only SQL in Neon to inspect `user_profiles`, verify `emailVerified = true`, check whether `clerkUserId` already has a separate row, and list `organization_members` + `organizations` + `workspaces`.
3. Verify in **Clerk Dashboard → Production → Users** that both Clerk IDs belong to the same legitimate owner (e.g., an older/deleted Clerk ID vs. a new Google OAuth Clerk ID). Never auto-merge based solely on email.
4. With explicit approval, update **only** `"clerkUserId"` on the existing `user_profiles` row inside a transaction guarded by `id`, `lower(email)`, old `"clerkUserId"`, and `NOT EXISTS (... WHERE "clerkUserId" = '<new-id>')`, preserving the internal `id` UUID and all organizations/workspaces.

### Failed Workspace Initialization
- Missing database tables (`P2021`) are caught at boot by `verifyDatabaseSchema()` before the API binds its port; run `pnpm --filter @nexus/api prisma:migrate` with `DIRECT_URL` configured.
- Non-401 API errors during workspace bootstrap (`/me`, `/orgs`) keep the user on the error boundary (`AuthErrorState`) with **Retry** and **Sign out** rather than redirecting to `/onboarding`.
