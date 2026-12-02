# ADR-002: Single-Tier RBAC and AuthProvider Abstraction

## Context
Managing both `OrganizationMember` and `WorkspaceMember` roles in MVP creates split-brain authorization edge cases, while coupling tests directly to Clerk's external API causes flakiness.

## Decision
1. Use `OrganizationMember` as the single RBAC role source for MVP, while keeping `(organizationId, workspaceId)` scoping on all domain queries.
2. Wrap JWT verification behind `AuthProvider` (Clerk in production, deterministic local verifier strictly restricted to `NODE_ENV=test`).

## Consequences
- Simpler onboarding and zero RBAC split-brain.
- `WorkspaceMember` can be added as an additive override in a future release if per-workspace roles are required.
- Boot-time validation guarantees `AUTH_PROVIDER=test` can never run in development or production.
