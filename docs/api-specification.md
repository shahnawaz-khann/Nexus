# NEXUS — API Specification (`/api/v1`)

## 1. Response Envelopes
- **Success:** `{ "success": true, "data": { ... }, "message"?: "..." }`
- **Error:** `{ "success": false, "error": { "code": "...", "message": "...", "details"?: ... }, "correlationId": "..." }`

## 2. Route Groups & Auth Boundaries
### Public
- `GET /api/v1/health` — Checks process & PostgreSQL readiness (`200` healthy, `503` degraded).

### Authenticated Only (Non-Tenant-Scoped Bootstrap)
- `GET /api/v1/me`, `PATCH /api/v1/me`
- `GET /api/v1/orgs`, `POST /api/v1/orgs`
- `POST /api/v1/invitations/accept`

### Authenticated + Tenant-Scoped (`X-Organization-Id`, `X-Workspace-Id`)
- Organizations & Workspaces: `GET/PATCH /org`, `GET/POST /workspaces`, `PATCH /workspaces/:id`
- Members & Invitations: `GET /members`, `POST /invitations`, `PATCH /members/:id/role`
- Projects & Tasks: `GET/POST /projects`, `GET/PATCH/DELETE /projects/:id`, `GET/POST /tasks`, `GET/PATCH/DELETE /tasks/:id`, `POST /tasks/:id/comments`
- Audit Logs: `GET /audit-logs` (append-only, read-only)

### Planned for Phase 3 (Engine & Reporting)
- Intent & Workflows: `GET /intent/capabilities`, `POST /intent/interpret`, `POST /workflows/:id/clarify`, `GET /workflows`, `GET /workflows/:id`, `POST /workflows/:id/cancel`
- Execution: `POST /workflows/:id/execute` (`Idempotency-Key`), `POST /executions/:id/retry`, `POST /executions/:id/cancel`, `GET /executions/:id`, `GET /executions`
- Approvals: `GET /approvals`, `POST /approvals/:id/approve`, `POST /approvals/:id/reject`
- Reports: `GET /reports`, `POST /reports/generate`, `GET /reports/:id/export?format=csv`
- Notifications: `GET /notifications`, `PATCH /notifications/:id/read`
