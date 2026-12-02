# AGENTS.md — Permanent Engineering Instructions for NEXUS

This file defines the non-negotiable architectural, coding, security, and testing rules for **NEXUS**.

## 1. Architecture & Module Boundaries
- **Modular Monolith (`pnpm` monorepo):**
  - `packages/shared`: Shared TypeScript types, Zod schemas, enums, RBAC matrix, Action Catalogue metadata, and error codes.
  - `apps/api`: Express.js backend organized in a strict 3-layer DAG:
    1. `core/` (`permissions`, `audit`, `notifications`) — no imports from `domain/` or `engine/`.
    2. `domain/` (`auth`, `organizations`, `workspaces`, `members`, `projects`, `tasks`, `reports`) — imports only `core/` and `config/`.
    3. `engine/` (`action-catalogue`, `intent`, `entity-resolution`, `workflows`, `approvals`, `execution`, `verification`, `recovery`) — imports `domain/` and `core/`, never controllers.
  - `apps/web`: Next.js App Router frontend.
- **No premature microservices, Redis, or message brokers** in MVP.

## 2. Locked Architectural Decisions
1. **Single-Tier RBAC:** `OrganizationMember` is the single role source (`OWNER`, `ADMIN`, `MANAGER`, `MEMBER`, `VIEWER`). Every query must still be scoped by both `organizationId` and `workspaceId`.
2. **Auth Abstraction:** Clerk JWT verification in production behind `AuthProvider`; deterministic test auth is strictly restricted to `NODE_ENV === 'test'`.
3. **Plan-Time Entity Resolution:** Resolve all entities to concrete IDs and `version` snapshots before preview/approval. Revalidate permissions, existence, and `version` at execution time; reject stale plans (`409 STALE_TARGET`).
4. **LLM Provider Abstraction:** Gemini (`GEMINI_MODEL`) is the default behind `LLMProvider`, with `MockLLMProvider` for automated tests. The LLM only outputs structured `IntentPlan` JSON against the allowlisted Action Catalogue; it never executes SQL, code, or authorization.
5. **Reports:** Structured JSON in-app + formula-safe CSV export (`=`, `+`, `-`, `@`, `\t`, `\r` neutralized). PDF deferred.

## 3. Critical Reliability & Security Rules
- **Atomic Step Execution:** Domain mutation + optimistic `version` check + `ExecutionAction` update + `AuditLog` insert MUST execute in a single `prisma.$transaction`.
- **Retry Safety:** Never blindly retry a `FAILED` action. Inspect persisted `ExecutionAction` and mutation outcome before retrying; already-committed mutations (`SUCCEEDED`) must never re-run even if post-commit verification or a later step failed.
- **Execution Recovery & Fencing:** Stale execution recovery must use conditional status-and-heartbeat updates (`WHERE status IN ('QUEUED', 'RUNNING') AND heartbeatAt < threshold`) and a `leaseToken` / `fencingToken` so a reclaimed runner cannot continue mutating state.
- **Append-Only Audit Logs:** `AuditLog` is strictly append-only; application code must never update or delete historical audit rows. Record `SUCCEEDED`, `FAILED`, `VERIFICATION_FAILED`, and `DENIED` outcomes distinctly.
- **Composite Tenant Foreign Keys:** Child tables reference composite `(id, organizationId)` or `(id, organizationId, workspaceId)` keys to enforce tenant isolation in PostgreSQL.
- **Plan Tamper Protection:** `Approval` locks `planHash = SHA256(canonical(steps))`. Execution must reject any `planHash` mismatch (`409 PLAN_TAMPERED`).

## 4. Coding & Testing Standards
- Strict TypeScript (`strict: true`, no `any`, no unsafe type assertions).
- Explicit discriminated unions and enums from `@nexus/shared` — no arbitrary status strings.
- Validate all external inputs and LLM outputs with Zod.
- Keep secrets out of source control and logs.
- Every feature must ship with unit/integration tests against isolated test PostgreSQL (`nexus_test` on port 5433).
- Never claim a check or test passed unless executed after the final edit.
