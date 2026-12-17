# CI/CD Pipeline System Design

## Purpose

This document defines how Migration Master SaaS changes are verified, promoted,
and deployed. It is the operational counterpart to the
[authoritative system design](../../architecture/system-design/WordPress%20to%20Shopify%20Migration%20System%20Design.md)
and records the decision rationale in
[ADR-0002](../../architecture/decisions/0002-migration-promotion-pipeline.md).

The pipeline's primary invariant is:

> A production application deployment cannot succeed unless the database schema
> required by that same commit has been verified and promoted successfully.

## Scope and ownership

This design covers the main Migration Master SaaS repository, its Neon schema,
its Vercel deployment, and the repository-level retention cleanup job.

The Shopify connector (`migration-master-connector/`) and WordPress source
plugin (`wordpress-source-connector/`) are independently deployable
components. They remain outside the SaaS deployment job and have no shared
release transaction. Their release procedures belong to their respective
repositories.

## Pipeline topology

```mermaid
flowchart TD
    PR[Pull request] --> DevCheck[Development migration verification]
    Main[Push to main] --> DevCheck
    DevCheck --> Manifest[Upload tested SHA-256 manifest]
    Manifest --> Approval[Protected production environment approval]
    Approval --> ProdMigration[Production migration and read-only verification]
    ProdMigration --> Deploy[Vercel production build and deployment]
    Schedule[Daily schedule] --> Cleanup[Retention cleanup]
```

The implementation consists of:

| Workflow | Trigger | Responsibility |
| --- | --- | --- |
| `.github/workflows/database-migrations.yml` | Migration-related pull request, push to `main`, manual dispatch | Verify migrations, promote the schema, and deploy the SaaS |
| `.github/workflows/retention-cleanup.yml` | Daily schedule or manual dispatch | Delete expired snapshots and old export artifacts |

Pull-request migration verification runs only when migration SQL, migration
tooling, dependency files, the workflow, or the Vercel configuration changes.
Every push to `main` runs the complete promotion pipeline, including
application-only changes, so deployment cannot bypass the schema gate.

## Development verification

The `development` job uses a separately credentialed, disposable Neon CI
branch. It:

1. verifies that the database hostname matches the expected development target
   and is not the production hostname;
2. applies pending SQL migrations;
3. runs write-capable snapshot smoke tests;
4. verifies the resulting schema and migration history; and
5. generates a deterministic manifest containing each migration filename and
   SHA-256 digest.

The manifest is uploaded as a workflow artifact named for the reviewed commit
SHA. This artifact proves which migration files were tested in development.

Production Neon must never be used as a write-capable test database. A CI
branch may be reset or recreated without affecting production.

## Production promotion

The `production-migration` job runs only for `main` and depends on successful
development verification. It is attached to the protected `production` GitHub
Environment, where required reviewers approve the operation.

Before changing production, the job:

1. downloads the migration manifest produced by the development job;
2. regenerates the manifest from the checked-out commit and compares it with
   the tested artifact;
3. verifies that the database hostname matches the expected production target
   and is not the development hostname; and
4. applies pending migrations.

Applied migrations are immutable. The `schema_migrations` table records each
filename and checksum, so editing an applied file fails the runner. Corrections
require a new migration. The existing production schema is adopted through the
bounded, schema-checked `020` baseline rather than replaying historical SQL.

After migration, the job performs read-only verification of the production
schema and migration history. It does not run write-capable smoke tests against
production.

## Application deployment

The `production-deploy` job depends on successful production migration. It has
`id-token: write` for Vercel authentication but has no access to Neon
credentials and is not attached to the environment that contains them.

The workflow authenticates to Vercel through GitHub OIDC and deploys the
reviewed commit with:

```text
vercel deploy --yes --prod --project <project-id>
```

Vercel performs the production build in its build environment, where sensitive
production environment variables remain available. The workflow therefore does
not run `vercel pull` or a local prebuilt `vercel build`. The commit SHA is
attached as deployment metadata so the deployed artifact can be traced to the
reviewed source.

Automatic production deployment from Git pushes is disabled in
`vercel.json`. The gated GitHub Actions job is the only production deployment
path, preventing the application from reaching production before its required
schema change.

## Security boundaries

```text
GitHub Actions
  ├─ development job → development Neon credentials
  ├─ production migration job → production Neon credentials
  └─ deployment job → Vercel OIDC identity only
```

The pipeline follows these rules:

- Database URLs are environment-scoped GitHub secrets and are scoped to the
  individual steps that connect to Neon.
- Checkout, dependency installation, manifest generation, artifact transfer,
  Vercel authentication, and deployment do not inherit database credentials.
- Database identity checks compare hostnames without logging full connection
  strings or credentials.
- Production deployment uses a short-lived OIDC-derived Vercel token instead
  of a stored long-lived token.
- The OIDC policy must restrict the identity to this repository, the `main`
  branch, and the `migration-master` Vercel project.
- The manifest contains migration filenames and hashes only; it does not
  contain database or application secrets.

## Failure and recovery behavior

| Failure | Required behavior |
| --- | --- |
| Development migration or smoke test fails | Stop before manifest upload and before any production operation |
| Tested manifest does not match the current commit | Stop before the production database is changed |
| Database target does not match the expected environment | Stop before applying migrations |
| Production approval is rejected or missing | Do not migrate or deploy |
| Production migration fails | Do not deploy; investigate the failed schema operation and migration history |
| Production schema verification fails | Do not deploy |
| Vercel build or deployment fails | The schema remains promoted, but the old application is not replaced; retry the deployment after correcting the build |
| Retention cleanup fails | No migration or deployment is affected; inspect the failed cleanup run and retry manually |

The pipeline does not attempt destructive rollback. Database recovery requires
a separately reviewed corrective migration or an explicitly approved recovery
procedure.

## Local development boundary

Local application changes do not run migrations automatically. `npm run dev`
starts Next.js only, while the `npm run db:*` commands remain explicit,
opt-in developer actions. The same reviewed commit and migration files are
used in development verification and production promotion.

## Operational gaps and extension rules

The current workflow verifies database migrations and delegates the application
build to Vercel. It does not run the SaaS lint, formatting, redirect, or
application test scripts as a separate GitHub Actions gate. If those checks
become release-blocking, add them to a dedicated continuous-integration job
that the production deployment depends on; do not hide them inside migration
steps.

The connector and plugin currently have no repository-level workflow under this
main repository. Their release automation must remain in their own component
repositories or be designed explicitly before being added. A shared workflow
must not grant one component access to another component's production
credentials.

Changes to promotion gates, environment boundaries, manifest integrity,
credential scope, or deployment ordering require an update to this document
and may require a new ADR.
