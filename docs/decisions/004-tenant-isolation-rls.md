# ADR-004: Tenant Isolation via Composite Foreign Keys (RLS Deferred)

## Context
Single-column foreign keys do not prevent cross-tenant references at the DB level. PostgreSQL Row-Level Security (RLS) provides session-level filtering but requires `SET LOCAL` inside explicit transactions on every request when using Prisma + transaction connection poolers.

## Decision
Enforce DB-level tenant isolation in MVP using **composite unique keys and composite foreign keys** (`(id, organizationId, workspaceId)`), paired with mandatory `TenantContext` scoping and cross-tenant integration tests. Defer PostgreSQL RLS to Phase 2+ Enterprise Compliance.

## Consequences
- Zero connection-pool poisoning risk and zero extra transaction round-trips on reads, while still preventing cross-tenant FKs at the PostgreSQL engine level.
