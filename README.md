# NEXUS

**"Your Intent. Your Workflow. Executed."**

NEXUS is an intent-native, multi-tenant business operations SaaS platform built for SpectoV National Hackathon SNH'26 (Challenge SNH-WD-05: WebIntentOS).

## Repository Layout
- `apps/api` — Express.js + Prisma modular monolith (`/api/v1`)
- `apps/web` — Next.js App Router enterprise UI
- `packages/shared` — Shared TypeScript contracts, enums, Zod schemas
- `docs/` — Product, architecture, database, API, security, testing, deployment docs, and ADRs

## Quick Start (Phase 1 Foundation)
```bash
cp .env.example .env
docker compose up -d --wait
pnpm install
pnpm typecheck
pnpm build
```

## Documentation
- [AGENTS.md](./AGENTS.md)
- [Product Requirements](./docs/PRD.md)
- [System Architecture](./docs/architecture.md)
- [Database Design](./docs/database-design.md)
- [API Specification](./docs/api-specification.md)
- [Security Policies](./docs/security.md)
- [Testing Strategy](./docs/testing-strategy.md)
- [Deployment Guide](./docs/deployment.md)
- [Architecture Decision Records](./docs/decisions/)
