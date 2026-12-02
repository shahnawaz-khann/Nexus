# NEXUS — Security Policies

1. **Authentication:** Production verifies Clerk JWTs server-side via `AuthProvider`. `AUTH_PROVIDER=test` is hard-blocked outside `NODE_ENV=test` by Zod env validation at boot.
2. **Authorization (RBAC):** Single-tier `OrganizationMember` roles (`OWNER`, `ADMIN`, `MANAGER`, `MEMBER`, `VIEWER`) enforced server-side on every endpoint and re-verified inside every execution step.
3. **Tenant Isolation:** Every tenant-scoped query requires `(organizationId, workspaceId)` and PostgreSQL enforces composite foreign keys so cross-tenant links cannot exist.
4. **AI Execution Boundaries:**
   - LLM only emits structured `IntentPlan` JSON matching the allowlisted Action Catalogue.
   - Untrusted task descriptions/comments are never placed in LLM system prompts.
   - `rawCommand` is capped at 1,000 chars and rate-limited per org.
5. **Approval Integrity:** `Approval` binds to `planHash = SHA256(canonical(steps))`. Separation of duties prevents self-approval on `HIGH`/`CRITICAL` risk plans when another `ADMIN`/`OWNER` exists.
6. **Audit Integrity:** `AuditLog` is append-only; no update or delete endpoints or service methods exist.
7. **CSV Formula Injection Protection:** Exported cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'`.
8. **Transport & Headers:** Helmet security headers, explicit `CORS_ORIGIN` allowlist, `100kb` JSON body limit, and Pino log redaction for tokens/secrets.
