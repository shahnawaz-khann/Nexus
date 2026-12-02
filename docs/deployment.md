# NEXUS — Deployment & Operations Guide

## 1. Target Topology
- **Frontend (`apps/web`):** Vercel (Next.js App Router).
- **Backend (`apps/api`):** Managed Node.js container (Render / Railway / Fly.io).
- **Database:** Managed PostgreSQL 16 (Neon / Supabase) with connection pooling and daily automated snapshots.

## 2. Startup & Migrations
- All required environment variables are validated at boot (`apps/api/src/config/env.ts`); invalid config fails fast.
- Production migrations run via `prisma migrate deploy` prior to rolling out new API instances (never `prisma migrate dev`).

## 3. Health, Shutdown & Observability
- `GET /api/v1/health` verifies live PostgreSQL connectivity (`SELECT 1`).
- `SIGTERM` / `SIGINT` initiates a 10s graceful drain, allowing in-flight step transactions to complete and closing Prisma connections cleanly.
- Structured JSON logs (`pino`) include `correlationId` and `executionId` with automatic secret redaction.

## 4. Known MVP Operational Boundaries
- Workflows execute in-process (max 10 steps, 5s per-step timeout, 30s total budget).
- Multi-instance horizontal scaling or multi-minute external jobs require migrating the execution runner to a durable job queue (PostgreSQL `SKIP LOCKED` or Redis/BullMQ).
