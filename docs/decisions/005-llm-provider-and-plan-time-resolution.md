# ADR-005: Provider-Agnostic LLM and Plan-Time Entity Resolution

## Context
Resolving symbolic queries at execution time allows target records to change after user approval. Coupling directly to one LLM SDK creates vendor lock-in and untestable CI pipelines.

## Decision
1. Abstract AI calls behind `LLMProvider`, defaulting to Gemini (`GEMINI_MODEL`) with `MockLLMProvider` for automated tests.
2. Resolve all entity references to concrete IDs and `version` snapshots during planning/clarification, locking them into `planHash`. Revalidate permissions, existence, and `version` at execution time.

## Consequences
- Users approve exact target records; stale targets fail safely with `409 STALE_TARGET` rather than silently mutating unintended rows.
