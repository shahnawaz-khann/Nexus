# ADR-003: Atomic Step Execution, Retry Safety, and Lease Fencing

## Context
Separating business mutations from `ExecutionAction` updates risks duplicate mutations on crash/retry. Similarly, a naive heartbeat reaper risks a paused runner resuming after reclamation.

## Decision
1. Commit domain mutation + optimistic `version` check + `ExecutionAction = SUCCEEDED` + `AuditLog` in one `prisma.$transaction`.
2. Run read-only verification post-commit; never re-execute a `SUCCEEDED` action on retry, and inspect persisted state before retrying uncertain `FAILED` outcomes.
3. Reclaim stale executions via conditional status-and-heartbeat updates and rotate a `leaseToken` (fencing token) checked before every step transaction.
4. Keep `AuditLog` strictly append-only with distinct `SUCCEEDED`, `FAILED`, `VERIFICATION_FAILED`, and `DENIED` statuses.

## Consequences
- Eliminates mutation/state drift and stale-runner races without requiring distributed locks or Redis in MVP.
