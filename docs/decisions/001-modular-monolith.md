# ADR-001: Modular Monolith in a pnpm Monorepo

## Context
NEXUS requires strict domain boundaries, shared TypeScript/Zod contracts between frontend and backend, and rapid, reliable iteration without distributed systems overhead.

## Decision
Use a `pnpm` workspace monorepo (`packages/shared`, `apps/api`, `apps/web`) with a strict 3-layer DAG (`core` → `domain` → `engine`) inside `apps/api`.

## Alternatives Considered
- **Microservices:** Rejected due to premature network, deployment, and distributed transaction complexity.
- **Separate repositories:** Rejected due to schema/contract drift between API and UI.

## Consequences
- Zero network hop between intent planning, domain services, and atomic DB transactions.
- Clean module boundaries allow extracting `engine/execution` into a worker service later if needed.
