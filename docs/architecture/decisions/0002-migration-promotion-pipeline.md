# ADR-0002: Database Migration Promotion Pipeline

- **Status:** Accepted — implemented
- **Date:** 2026-12-17
- **Decision:** Verify every migration in development, protect production promotion with a GitHub Environment approval, and deploy the Vercel application only after production schema verification succeeds.
- **Scope:** Migration Master SaaS database migrations and production deployment

## Context

The SaaS migrations are idempotent SQL files under `db/migrations/`. They were previously applied by a manual command, while Vercel deployment and GitHub Actions were independent. This meant a deployment could reach production before its required schema migration, and the health endpoint only proved that `SELECT 1` worked.

The repository also had no migration history. Changing an already-applied SQL file was not detected, and there was no automated proof that the exact files tested in development were the files promoted to production.

## Decision

Use `.github/workflows/database-migrations.yml` as the promotion pipeline. Every push to `main` runs the pipeline, including application-only changes, so the application cannot be deployed independently of the migration gate. Pull requests that touch migration tooling or SQL run development verification only:

1. Apply pending migrations to the disposable development Neon CI branch.
2. Run write-capable snapshot smoke tests against that CI branch.
3. Verify the CI branch schema and migration history.
4. Upload a SHA-256 migration manifest as a workflow artifact.
5. Wait for approval of the protected `production` GitHub Environment.
6. Compare the current migration manifest with the CI-tested artifact.
7. Verify the production database hostname against an expected value.
8. Apply pending migrations to production.
9. Verify the production schema and migration history read-only.
10. In a separate job, submit the reviewed commit to Vercel for a production build and deployment.

The production migration and Vercel deployment run in separate jobs. The migration job is attached to the protected `production` environment and has no OIDC permission. The deployment job depends on the successful migration job, has OIDC permission for Vercel authentication, and is not attached to any environment that contains Neon credentials.

## Database boundary

Local application changes do not run migrations automatically. The `npm run db:*` commands are explicit developer commands; `npm run dev` only starts Next.js. Pull-request migration checks run only when migration SQL or migration tooling changes, and deployment-time checks run from the same reviewed commit.

Production Neon is the single application database and is never used as a write-capable test database. The Neon CI branch is an isolated, disposable verification sandbox created from production, not a second development environment that developers or the application must maintain. Normal CI runs may leave it at the current schema to test incremental upgrades. Reset or recreate the branch before a run that requires a clean-slate proof.

The CI branch has separate credentials and a different hostname. Hostname allow/deny guards prevent the development and production jobs from connecting to each other's database. Database URLs are environment-scoped GitHub secrets and are never written to artifacts or logs.

Database secrets are scoped to the individual steps that connect to Neon, not to entire jobs. Checkout, dependency installation, manifest generation, artifact transfer, Vercel authentication, build, and deployment steps therefore do not inherit `DATABASE_URL` or database host metadata. The Vercel OIDC authentication action receives the GitHub OIDC request capability and the non-sensitive Vercel team/project identifiers, but no Neon credential.

`schema_migrations` records the filename and checksum of each completed migration. An applied file cannot be edited without the runner failing on a checksum mismatch. The existing production database is adopted with an explicit `--baseline-through=020` cutoff after its expected legacy tables are verified. The runner records migrations through that cutoff without replaying historical SQL, then applies the tracking migration and any later migration normally. A new database does not use baseline mode and applies every migration from scratch.

Production verification does not run write-capable smoke tests. It only confirms schema objects and migration history after the approved migration.

## Alternatives considered

### Run all tests directly against production

Rejected because it couples verification to production data and cannot prove that a migration was safe before touching production. The same race applies to Vercel's Git-triggered production deployment: a merge to `main` can reach Vercel before the protected migration workflow completes.

### Rely on Vercel's automatic Git deployment

Rejected because deployment and database migration would race. The application could become active before its schema was ready. Automatic Git-triggered production deployments are disabled so this workflow is the single production deployment path.

### Keep manual production migration commands

Rejected because there is no enforced environment boundary, manifest comparison, or repeatable promotion evidence.

## Consequences

- Production promotion requires GitHub Environment configuration and an explicit reviewer approval.
- Production Neon remains the only application database. CI uses a separately credentialed, disposable Neon branch that is not connected to the application.
- Local development does not automatically run migrations; database commands remain explicit and opt-in.
- The CI branch may be reset or recreated without affecting production or application behavior.
- Applied migration files are immutable. A correction requires a new migration file.
- The first tracked production run adopts the verified legacy schema through migration `020` without replaying historical SQL. This baseline is explicit, bounded, and fails if the expected legacy tables are absent.
- Vercel deployment uses a short-lived OIDC-derived CLI token rather than a stored long-lived token. The identity is restricted to this repository, the `main` branch, and the `migration-master` Vercel project.
- The repository-level `vercel.json` sets `git.deploymentEnabled.main` to `false`. Vercel therefore does not create a production deployment from a Git commit or merge to `main`; PR preview branches remain deployable, and only the gated CLI job can deploy production.

## Security and operational requirements

Create these GitHub Environments:

### `development`

Required reviewers: none. Configure secrets:

- `DATABASE_URL`: development Neon connection string
- `EXPECTED_DATABASE_HOST`: development Neon hostname
- `PRODUCTION_DATABASE_HOST`: production Neon hostname, used only as a deny guard

### `production`

Required reviewers: at least one repository owner. Restrict deployment branches to `main` when available. Configure secrets:

- `DATABASE_URL`: production Neon connection string
- `EXPECTED_DATABASE_HOST`: production Neon hostname
- `DEVELOPMENT_DATABASE_HOST`: development Neon hostname, used only as a deny guard

Configure these non-sensitive GitHub Actions repository variables:

- `VERCEL_ORG_ID`: canonical Vercel team ID
- `VERCEL_PROJECT_ID`: Vercel project ID

The production job exchanges its GitHub OIDC identity for a short-lived Vercel CLI token. The Vercel OIDC policy must restrict the identity to this repository, the `main` branch, and this Vercel project. Do not store a long-lived `VERCEL_TOKEN` secret. The deployment job passes `VERCEL_PROJECT_ID` explicitly to `vercel deploy` so a fresh runner does not depend on a pre-existing `.vercel` project link. The OIDC policy allows only the production `deploy` command for that project. The workflow records the GitHub commit SHA as Vercel deployment metadata so the promoted deployment can be audited against the reviewed commit.

The workflow uploads the reviewed source tree to Vercel and lets Vercel perform the production build in its build environment. This is required because Vercel sensitive environment variables cannot be downloaded to a CI runner. The workflow therefore does not run `vercel pull` or a local prebuilt `vercel build`; doing so would either fail under the command-scoped OIDC policy or replace sensitive production values with placeholders. `.vercelignore` excludes local environment files, generated promotion/build files, dependencies, and the independently deployed connector repositories from the uploaded SaaS source bundle.

In Vercel, automatic production deployment from Git pushes is disabled. The repository-level `vercel.json` sets `git.deploymentEnabled.main` to `false`, so the rule is applied to the reviewed commit itself and cannot be bypassed by project-dashboard drift. The workflow performs the production deployment after migration verification so code and schema move together.
