# AI Agent Instructions

These instructions apply to the entire repository, including `src/`, `scripts/`, `db/`, `wordpress-source-connector/`, and `migration-master-connector/`.

## 1. Start with project context

Before editing, analyzing, refactoring, or suggesting code changes:

1. Read `README.md` to understand the product goal and supported migration scope.
2. Read the current architecture and decisions relevant to the task:
   - `docs/architecture/system-design/Migration System Design Quick Guide.md` for a fast orientation
   - `docs/architecture/system-design/WordPress to Shopify Migration System Design.md` for authoritative details
   - `docs/architecture/decisions/README.md`
   - Any ADR or linked plan referenced by the task.
3. For changes involving either connector, also read its local documentation:
   - `migration-master-connector/README.md`
   - `migration-master-connector/docs/API_INTEGRATION.md`
   - `migration-master-connector/REVERSE_MIGRATION_PLAN.md` when relevant
   - `wordpress-source-connector/README.md`
4. Inspect the existing implementation and tests before choosing an approach. Do not assume a feature is absent or unfinished based only on documentation; verify the code.
5. Identify the affected component boundaries and confirm that the proposed change respects the documented ownership model.

Do not touch code until this context is understood. If required context is missing, ambiguous, or contradictory, investigate it or ask a focused question before making changes.

## 2. Keep work aligned with project goals

- Every change must support the documented migration product goal and the architecture's component ownership.
- Before implementation, state briefly how the change advances the goal.
- If a requested change conflicts with the project goal, an accepted ADR, a security boundary, or the ownership model, do not silently implement it. Explain the conflict, identify the affected goals and trade-offs, and propose a goal-aligned alternative or request confirmation for an intentional exception.
- Do not expand scope into the WordPress plugin, SaaS, or Shopify connector beyond their documented responsibilities without an explicit design decision.
- Preserve these core boundaries:
  - The WordPress source plugin remains a read-only source where practical.
  - The Migration Master SaaS owns migration decisions, validation, batching, progress, billing, and publishing choices.
  - The Shopify connector owns OAuth, tokens, Shopify GraphQL execution, and Shopify-side writes.
  - Shopify access tokens, channel secrets, and database credentials must never be exposed to the browser or committed to source control.

## 3. Write clean, reusable code

- Follow the repository's existing TypeScript, React, Next.js, and formatting conventions.
- Prefer small, focused functions and clear names over clever or repetitive code.
- Reuse existing domain types, validation, database helpers, and pipeline abstractions rather than creating parallel implementations.
- Keep resource-specific behavior behind explicit configuration or strategy boundaries when the same workflow applies to multiple resources.
- Avoid speculative abstractions, hidden side effects, duplicated constants, dead branches, and changes unrelated to the task.
- Keep secrets and environment-specific configuration out of source code. Never print or expose credentials in logs, test output, documentation, or responses.
- Preserve backward compatibility unless the task explicitly includes a breaking change.

## 4. Design for scale

- Prefer bounded batches, pagination, resumable work, and idempotent operations over unbounded processing.
- Avoid loading entire datasets into memory when they can be streamed, paginated, or processed in chunks.
- Assume external APIs may be slow, rate-limited, or temporarily unavailable. Handle retry, cancellation, partial failure, and duplicate requests deliberately.
- Use unique constraints, atomic SQL statements, and explicit reconciliation or retry rules where the Neon HTTP driver's sessionless transaction model requires them.
- Keep services independently deployable and respect the repository boundary between the SaaS, WordPress plugin, and Shopify connector.
- Do not add a dependency, infrastructure service, or data model without explaining why the existing stack cannot satisfy the requirement.

## 5. Maintain design documentation

- Treat `docs/architecture/system-design/` as the current system-level design and `docs/architecture/decisions/` as the record of significant architecture decisions.
- For a major system-level change, update the relevant system design document in the same change. This includes changes to component ownership, request flow, data flow, persistence, security boundaries, migration execution, billing, or deployment topology.
- Add or update an ADR when a change introduces or replaces a significant architectural decision, changes a component boundary, or selects between meaningful long-term alternatives. Follow the format and lifecycle in `docs/architecture/decisions/README.md`.
- Keep documentation concise and current. Explain intent, responsibilities, flow, invariants, failure behavior, and important trade-offs; do not turn it into a line-by-line implementation guide.
- Update affected links and indexes when documents are added, renamed, or superseded.

## 6. Keep the repository clean

- Remove obsolete, unused, generated, or temporary files created by the current work.
- Delete dead code, stale comments, unused exports, duplicate implementations, and obsolete configuration when they are no longer referenced.
- Do not delete files or directories merely because they appear unused without checking references, runtime configuration, deployment workflows, generated artifacts, and the separate Git repositories inside this workspace.
- Never remove unrelated user work, local environment files, migrations, or production safeguards. Confirm ambiguous cleanup targets before deletion.
- Do not commit secrets, generated build output, dependency folders, logs, or local credentials.

## 7. Verify changes before declaring completion

- Run the narrowest relevant checks first, then broader checks when the risk warrants it.
- Use the repository scripts where available, including `npm run format:check`, `npm run lint`, `npm run build`, `npm run test:redirects`, and migration smoke checks as relevant.
- Test success paths, validation failures, retries/idempotency, partial failures, and authorization or secret-handling boundaries when affected.
- For database changes, add an idempotent migration under `db/migrations/`, verify it against the local/test database, and review it before production application.
- Never edit a migration that has already been applied. Add a new migration instead; the runner records migration checksums and rejects changed applied files.
- Use the database migration workflow for promotion: development verification, manifest comparison, protected production approval, production schema verification, then Vercel deployment. See ADR-0002.
- For migration behavior, verify the complete local path against the project goal and inspect the resulting data and error reporting before requesting production deployment.
- Never claim a migration or feature works without running the relevant verification. If verification is blocked, report the exact blocker and what remains unverified.

## 8. Production Neon is a separate, gated step

Local migration success does not authorize a production database change.

- Treat production Neon as a distinct environment with a distinct `DATABASE_URL`.
- Before any production database operation:
  1. Confirm the migration works locally and its output has been verified against the project goal.
  2. Review the exact SQL migrations, scripts, and expected effects.
  3. Confirm that the target is production by checking the non-secret Neon host/database identity; never expose the full connection string.
  4. Obtain explicit user approval for the exact production operation.
  5. Run the approved migration using `npm run db:migrate` with the production environment configured.
  6. Verify the resulting schema and behavior, and report failures without attempting destructive recovery unless separately approved.
- Never point local development at production Neon as a shortcut.
- Never use production Neon for destructive testing, experimentation, cleanup, or unverified migrations.
- Schema changes must be additive and idempotent where possible, with a clear rollback or recovery plan before execution.

## Completion checklist

Before finishing a task, confirm:

- Project goals and relevant design decisions were read.
- The implementation respects component ownership and security boundaries.
- The code is clean, reusable, and designed for bounded, reliable operation.
- Relevant system design and/or ADR documentation was updated when required.
- Unused files and dead code introduced or made obsolete by the change were removed safely.
- Relevant checks were run and their results reported honestly.
- No production Neon change was made without explicit approval and production verification.
