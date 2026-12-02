# NEXUS — Database Design (PostgreSQL + Prisma)

## 1. Tenancy & Isolation Strategy
- **Single-Tier RBAC:** `OrganizationMember` (`OWNER | ADMIN | MANAGER | MEMBER | VIEWER`) governs permissions across all workspaces in an organization.
- **Composite Tenant Foreign Keys:** Parent tables expose `@@unique([id, organizationId])` (`Workspace`) and `@@unique([id, organizationId, workspaceId])` (`Project`, `Task`, `Workflow`). Child tables reference these composite keys so cross-tenant references are rejected by PostgreSQL itself.
- **PostgreSQL RLS:** Deferred to Phase 2+ Enterprise Compliance (see `docs/decisions/004-tenant-isolation-rls.md`) to avoid Prisma + transaction-pooler `SET LOCAL` overhead in MVP.

## 2. Core Entities
- **Identity & Tenancy:** `UserProfile`, `Organization`, `OrganizationMember`, `Workspace`, `Invitation`
- **Business Domain:** `Project` (with `version`), `Task` (with `version`), `TaskComment`
- **Workflow & Execution:** `Workflow` (`planHash`), `WorkflowStep` (`targetVersionJson`, `@@unique([workflowId, stepOrder])`), `WorkflowExecution` (`idempotencyKey` unique, `heartbeatAt`, `leaseToken`, partial unique index on active runs), `ExecutionAction` (`verificationStatus`, `isRetryable`), `Approval` (`planHash`)
- **Governance & Output:** `AuditLog` (append-only), `Report`, `Notification`

## 3. Concurrency & Integrity Controls
- **Optimistic Concurrency:** `Project` and `Task` include integer `version` incremented on every mutation (`updateMany` checking `version`).
- **Active Execution Lock:** Partial unique index `uq_active_workflow_execution ON workflow_executions (workflow_id) WHERE status IN ('QUEUED', 'RUNNING')`.
- **Append-Only AuditLog:** No `UPDATE` or `DELETE` operations in application code; distinct `AuditStatus` values (`SUCCEEDED`, `FAILED`, `VERIFICATION_FAILED`, `DENIED`).
