# NEXUS — System Architecture

## 1. Architectural Style
NEXUS is a **modular monolith** in a `pnpm` workspace (`apps/web`, `apps/api`, `packages/shared`).

### Backend 3-Layer DAG (`apps/api/src`)
1. `core/` (`permissions`, `audit`, `notifications`) — zero dependencies on domain or engine.
2. `domain/` (`auth`, `organizations`, `workspaces`, `members`, `projects`, `tasks`, `reports`) — depends only on `core/` and `config/`.
3. `engine/` (`action-catalogue`, `intent`, `entity-resolution`, `workflows`, `approvals`, `execution`, `verification`, `recovery`) — invokes `domain/` services directly (never controllers).

## 2. Intent-to-Execution Lifecycle
1. **Interpret (`POST /api/v1/intent/interpret`):** `LLMProvider` (Gemini default, Mock for tests) converts `rawCommand` into a Zod-validated `IntentPlan` using only the allowlisted Action Catalogue.
2. **Plan-Time Entity Resolution:** Deterministic Prisma queries scoped by `(organizationId, workspaceId)` resolve symbolic references to concrete UUIDs and `version` snapshots. Ambiguity returns `CLARIFICATION_REQUIRED` with candidate options.
3. **Plan Lock:** `WorkflowPlanner` persists `WorkflowStep[]` and computes `planHash = SHA256(canonical(steps))`.
4. **Pre-Flight RBAC & Approval:** `PermissionEngine` checks every step. `HIGH`/`CRITICAL` risk steps require an `Approval` bound to `planHash`.
5. **Atomic Step Execution:** Each step runs inside a single `prisma.$transaction`:
   - Re-verify permissions + optimistic `version` check.
   - Apply domain mutation.
   - Mark `ExecutionAction = SUCCEEDED`.
   - Append `AuditLog` (`SUCCEEDED`).
6. **Post-Commit Verification:** Read committed DB state and record `verificationStatus` (`VERIFIED` or `VERIFICATION_FAILED`).

## 3. Retry Safety & Uncertain Transaction Outcomes
- **Never blindly retry a `FAILED` action.** If a DB connection drops during commit, the transaction outcome may be uncertain.
- Before retrying, the runner inspects the persisted `ExecutionAction` **and** checks the target entity's current state/version against the intended mutation outcome.
- Already-committed steps (`ExecutionAction.status === 'SUCCEEDED'`) are **never re-executed** even if post-commit verification or a subsequent step failed.

## 4. Stale Execution Recovery & Fencing
- `WorkflowExecution` tracks `heartbeatAt` and a `leaseToken` (fencing token).
- Conditional recovery updates (`WHERE id = ? AND status IN ('QUEUED', 'RUNNING') AND heartbeatAt < threshold`) reclaim stale executions and rotate/invalidate `leaseToken`.
- Before every step transaction, the active runner verifies its `leaseToken` matches the persisted `WorkflowExecution.leaseToken` (and `status === 'RUNNING'`), preventing a paused/slow old runner from mutating state after reclamation.

## 5. MVP Production Boundary (In-Process Execution Limits)
- MVP executes workflows in-process within bounded limits (max `10` steps, `5s` per-step DB timeout, `30s` total execution budget).
- **Known MVP Limitations:**
  - Not durable across multi-minute external jobs.
  - Not designed for horizontal multi-instance worker coordination without a shared queue.
  - Active executions during a rolling deployment are interrupted gracefully (`SIGTERM` drain up to `10s`, remaining marked `SERVER_INTERRUPTED` / retryable).
- **Migration Path:** Extract `engine/execution` runner behind a queue interface (e.g., PostgreSQL `SKIP LOCKED` job table or Redis/BullMQ) when long-running or multi-instance workloads are required.
