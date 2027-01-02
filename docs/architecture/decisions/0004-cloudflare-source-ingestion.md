# ADR-0004: Cloudflare Source Ingestion

- **Status:** Accepted — implemented
- **Date:** 2026-12-18
- **Decision:** Run resumable source ingestion in Cloudflare Workers and Workflows while Vercel remains the control plane, using Neon for durable run and snapshot truth and Neon Object Storage for immutable source payloads.
- **Scope:** Migration Master SaaS, source ingestion, Cloudflare deployment topology, WooCommerce and WordPress source data access

## Context

The SaaS currently fetches WordPress and Shopify source data during
Vercel-hosted requests. Long crawls are vulnerable to request timeouts, browser
lifecycle coupling, and interrupted work. Source reads also lack a shared
retry, backoff, adaptive slowdown, circuit-breaking, and resume policy. A
snapshot refresh can currently remove the previous usable pages before its
replacement has been verified.

A scalable ingestion layer must move long-running fetching out of Vercel without
moving migration decisions or destination credentials into the Worker. The
initial implementation must also remain viable on Cloudflare's free tier.

## Decision

Use a dedicated `migration-master-ingestion-worker` Cloudflare Worker with one
Workflow per ingestion run. The SaaS creates or deduplicates a run, sends one
signed start request to the Worker, and exposes status and cancellation through
server-side APIs.

The Worker executes deterministic chunks of ten source pages sequentially.
Each chunk is one Workflow step, keeping a 1,000-page crawl near 100 steps
rather than consuming 1,000 free-tier steps. Page commits are idempotent and
the next chunk checkpoint is durable in Neon. Transient failures use bounded
retries with jitter, `Retry-After`, adaptive source-host slowdown, and circuit
breaking. Maximum pages, chunks, run duration, global/project/source-host
concurrency, and daily source-request accounting are mandatory safeguards.

Neon stores ingestion runs, page commits, and versioned snapshots. The Worker
writes only the data plane state needed for resumability and progress. Neon
Object Storage holds immutable compressed page-chunk payloads in a private
branch-scoped bucket, but it is not the source of truth. The Worker receives
only scoped storage credentials and treats object deletion as payload cleanup,
not as deletion of the authoritative Neon run or snapshot state. R2 remains a
possible later replacement for very large binary media and does not require
activation for the first vertical slice.

Development and production use separate Workers, Workflow names, Neon branches,
buckets, and credentials. The Vercel Development environment points only to
the development Worker; Production and Preview retain the production Worker.
No development bucket endpoint or credential may be installed in the
production Worker.

### Component boundary

- Vercel/SaaS owns merchant authentication, migration intent, resource
  selection, validation policy, billing, progress presentation, cancellation
  intent, and publication decisions.
- Cloudflare owns background source fetching, bounded execution, retry and
  slowdown behavior, chunk checkpoints, and idempotent page commits.
- Neon owns durable ingestion run, page-commit, and versioned-snapshot state.
- The WordPress plugin remains a read-only source adapter.
- The Shopify connector remains the only holder of Shopify OAuth credentials and
  the only executor of Shopify GraphQL and Bulk Operations.
- Browser code never receives the Worker URL, ingestion secret, database URL,
  Redis token, Shopify token, or connector channel secret.

### SaaS-to-Worker authentication

The SaaS and Worker share a dedicated ingestion secret. Every Worker request
except the liveness endpoint is authenticated with HMAC-SHA256 over the method,
path, timestamp, nonce, and SHA-256 body hash. Timestamps have a short
acceptance window. Nonces are consumed atomically in Upstash Redis, and replay
protection fails closed when Redis is unavailable.

The Vercel application receives `CLOUDFLARE_INGESTION_URL`,
`CLOUDFLARE_INGESTION_SECRET`, and `CLOUDFLARE_INGESTION_DATABASE_URL`. The
last value points to the same branch-scoped ingestion database as the Worker:
`ci-development` in Development and `main` in Production/Preview. It is used
only for server-side ownership checks and does not give the browser access to
a database URL. The Vercel application must not receive a Cloudflare account
token.
The Worker receives `DATABASE_URL`, `INGESTION_AUTH_SECRET`, the existing
Upstash REST credentials, `SAAS_URL`, `SAAS_PUBLISH_SECRET`, and branch-scoped
Neon Object Storage credentials limited to `storage:read` and
`storage:write`. Shopify credentials are not copied into the Worker.

The final Worker-to-Shopify-connector authenticated channel is a separate
implementation decision. It must not weaken the connector's ownership of
Shopify OAuth sessions or GraphQL execution.

### Source data access

Source ingestion supports both WordPress plugin and WooCommerce REST API
sources:

- **WordPress plugin resources** (`posts`, `pages`, `categories`/terms): The
  Worker fetches using `sourceToken` (plugin token), authenticated with
  `X-Migration-Master-Token` against `wp-json/migration-master/v1/{path}`.
- **WooCommerce resources** (`products`, `customers`, `coupons`, `orders`): The
  Worker fetches using `wooConsumerKey`/`wooConsumerSecret`, authenticated with
  `Authorization: Basic` against `wp-json/wc/v3/{resource}`.

  For `products`, WooCommerce list payloads carry `variations: [123, 456]` —
  numeric variation ids only. WooCommerce stores the real stock on each variation,
  not on the parent, so the Worker expands those ids through
  `GET /wp-json/wc/v3/products/{id}/variations/{variation_id}` (bounded
  concurrency, per-request timeout) before publishing pages. A product whose
  variation fetch fails keeps its numeric ids, so downstream validation and
  export flag the gap instead of importing 0 stock silently. This is why every
  downstream pipeline (CSV export, WXR, direct import) reads full variation
  objects rather than inventing parent-level stock.

WooCommerce credentials are supplied by the SaaS from `migration_connections`
and are not persisted in the Worker beyond a single run's lifetime.

### Snapshot publication

After each chunk is committed to `ingestion_page_commits`, the Worker calls
`POST {SAAS_URL}/api/ingestion/publish` with the chunk's decompressed records,
authenticated by `X-Ingestion-Publish-Secret` (configured as
`SAAS_PUBLISH_SECRET` in both SaaS and Worker). The SaaS:

1. Creates the `source_snapshots` row in `FETCHING` status on the first chunk
   (`isFirst`), keyed by the ingestion `runId`.
2. Appends the chunk's pages to `source_snapshot_pages` using the crawler's
   actual page numbers (`pageNo`), so out-of-order or multi-request chunks
   never collide.
3. On the final chunk (`isFinal`), marks the snapshot `READY` with the real
   `total_pages` from the Worker's payload, so downstream export and import
   pipelines read every page.

The snapshot is then consumed by the export pipeline
(`src/lib/export-pipeline.ts`) for CSV/WXR generation and by the direct import
route (`src/app/api/wordpress/migration/[resource]/import/route.ts`) for
Shopify-bound writes.

### Snapshot publication and retention

A refresh builds a new versioned snapshot alongside the previous published
snapshot. The previous snapshot remains usable until the replacement is
complete, verified, and published by the SaaS. Publication atomically
supersedes the previous version.

Payload objects may be deleted after their associated migration is complete and
the snapshot has been verified and published, or explicitly superseded. Cleanup
must be delayed and idempotent. Deleting an object does not delete or alter the
authoritative Neon run or snapshot status, which remains available for audit and
reconciliation. A bucket lifecycle rule is a safety net, not the primary
completion mechanism.

### Free-tier constraints

The first deployment targets Workers Free. It uses one Workflow step per
ten-page chunk, retains successful instances briefly, and avoids Durable
Objects until their operational value justifies the additional state model.
Neon Object Storage is included in the project's existing free allowance and
does not require a separate Cloudflare storage checkout. Capacity must be
load-tested before production use; passing a local smoke test is not evidence
that free-tier limits are sufficient.

## Alternatives considered

### Keep source fetching in Vercel requests

Rejected because request and browser lifecycles make large, resumable crawls
fragile and couple source throughput to the control plane.

### Use one Cloudflare Workflow step per page

Rejected for the initial free-tier design because a 1,000-page crawl would
consume roughly 1,000 steps and leave little headroom under the 1,024-step
limit. Ten-page chunks balance resumability against step budget.

### Use Cloudflare Queues

Rejected initially because Workflows already provide durable execution and
resumption. Queues can be reconsidered if independent fan-out or buffering is
required.

### Use Durable Objects for every run

Rejected initially because Neon and existing Redis admission controls can
provide the required durable truth and bounded admission with fewer products.
A Durable Object may later provide stronger per-run coordination.

### Keep every payload in Neon Object Storage

Selected because it provides 5 GB of free project storage, supports objects up
to 5 GiB in a single request, is available in the project's region, and avoids
a separate Cloudflare storage checkout. Payloads remain branch-aware and
replaceable. Storing objects directly in PostgreSQL was considered simpler but
would bloat transactional state; R2 remains preferable for very large binary
media later.

### Use a Durable Object for run coordination and payloads

Not selected for the initial implementation. Workflows already provide durable
step execution and resumption, while Neon supplies the authoritative
checkpoint. A Durable Object can later serialize a single run if concurrent
same-run execution becomes a demonstrated requirement, but adding it now would
introduce another state model without improving the first vertical slice.

### Delete payload objects immediately after import

Rejected because an import completion does not by itself prove that every
downstream review, verification, retry, and reconciliation need has ended.
Deletion follows verified publication or explicit supersession, with an
idempotent cleanup job and optional lifecycle safety net.

## Consequences

- Vercel no longer carries long source-fetch requests.
- Runs can resume from durable chunk and page state after interruption.
- Snapshot refreshes no longer destroy the last usable published snapshot.
- Cloudflare and Neon become required for the ingestion data plane.
- The shared ingestion secret, replay store, database schema, and Worker
  lifecycle add operational setup and monitoring requirements.
- Neon Object Storage creates a payload cleanup surface and must remain bounded
  by the 5 GB free-project allowance and object-operation limits.
- Free-tier capacity remains unproven until representative load tests pass.
- WooCommerce credentials pass through the SaaS to the Worker per run and are
  not stored in the Worker beyond the run's lifetime.
- The SaaS exposes `/api/ingestion/publish` as a Worker-facing endpoint for
  publishing completed snapshot pages; it is HMAC-protected by
  `SAAS_PUBLISH_SECRET`.
