# NEXUS — Testing Strategy

## 1. Environments
- **Unit & Integration:** Vitest + Supertest running against isolated Docker PostgreSQL (`nexus_test` on port `5433`), `AUTH_PROVIDER=test`, `LLM_PROVIDER=mock`.
- **End-to-End:** Playwright against live Next.js + Express + isolated test PostgreSQL.

## 2. Mandatory Coverage Areas
- **Unit:** Env validation, RBAC policy matrix, Action Catalogue Zod schemas, `planHash` determinism, CSV formula neutralization, failure classification.
- **Integration:**
  - Cross-tenant isolation (API `403` + PostgreSQL composite FK rejection).
  - Atomic step execution: simulated post-commit verification failure + retry never duplicates committed mutations.
  - Concurrent `execute` (`idempotencyKey` + partial unique index) and concurrent `approve`/`reject` race conditions.
  - Stale execution reclamation & `leaseToken` fencing.
  - `planHash` tamper detection and `version` conflict (`409 STALE_TARGET`).
- **E2E (15 Core Journeys):** Sign-in, org/workspace onboarding, project/task CRUD, natural-language assignment, multi-step workflow, approval gating, unauthorized rejection, ambiguity clarification, AI failure handling, DB failure recovery, idempotent retry, verified state, audit log inspection, CSV export.
