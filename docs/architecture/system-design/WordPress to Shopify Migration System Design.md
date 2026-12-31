# WordPress to Shopify Migration System Design

## Purpose

This document describes the ownership and request flow for the WordPress-to-Shopify direct migration path. It is intentionally a concise system-design note, not an implementation guide.

For a fast orientation, start with the [Migration System Design Quick Guide](Migration%20System%20Design%20Quick%20Guide.md). This document remains the authoritative source for architecture details.

## Core principle

> The Migration Master SaaS controls the migration workflow. The WordPress plugin provides source data. The Shopify connector securely executes Shopify operations.

In one sentence: **the SaaS decides what and how to migrate, the WordPress plugin exposes source data, and the Shopify connector performs Shopify writes.**

## System architecture diagram

```mermaid
flowchart LR
    Merchant[Merchant / Browser]

    subgraph Source[Source site]
        WP[WordPress / WooCommerce]
        WPP[WordPress Source Plugin]
        WP --> WPP
    end

    subgraph SaaS[Migration Master SaaS]
        API[Next.js server routes]
        Workflow[Migration workflow]
        Jobs[Job and progress management]
        Billing[Billing and credits]
        API --> Workflow
        Workflow --> Jobs
        Workflow --> Billing
    end

    DB[(Neon PostgreSQL)]
    Capacity[(Upstash Redis leases)]

    subgraph Target[Shopify integration]
        Connector[Shopify Connector]
        Shopify[Shopify Store]
        Connector -->|Admin GraphQL| Shopify
        Connector <-->|Ephemeral tick capacity| Capacity
    end

    Merchant -->|Authenticated HTTPS| API
    Workflow -->|Read-only authenticated requests| WPP
    WPP -->|Paginated source records| Workflow
    Workflow <-->|Migration state, jobs, billing| DB
    API -->|Signed server-to-server command| Connector
    Connector <-->|Shared connection state| DB
    Connector -->|Stored OAuth token| Shopify

    classDef trusted fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20
    classDef control fill:#e3f2fd,stroke:#1565c0,color:#0d47a1
    classDef external fill:#fff3e0,stroke:#ef6c00,color:#e65100
    classDef data fill:#f3e5f5,stroke:#7b1fa2,color:#4a148c

    class Merchant external
    class WP,WPP external
    class API,Workflow,Jobs,Billing control
    class Connector external
    class Shopify external
    class DB data
    class Capacity data
```

### How to read the diagram

- The **browser** can communicate only with the SaaS. It never receives a Shopify access token, connector channel secret, plugin token, or database credential.
- The **WordPress plugin** is a read-only source adapter. The SaaS asks for records; the plugin returns authenticated, paginated data.
- The **SaaS** is the control plane. It owns user intent, validation, normalization, resource selection, batching, retry decisions, billing, and progress reporting.
- The **Shopify connector** is the execution layer. It keeps the Shopify OAuth session and performs Admin GraphQL operations on behalf of the SaaS.
- **Neon** stores SaaS migration state and shared project/channel state. The connector does not make migration policy decisions, even when it persists connector-side jobs.
- **Upstash Redis** stores only short-lived import-tick leases used by the connector to coordinate capacity across instances. It is not a source of truth for jobs, items, mappings, or billing.

### Import request sequence

```mermaid
sequenceDiagram
    actor Merchant
    participant UI as Migration Master Dashboard
    participant SaaS as Migration Master SaaS
    participant WP as WordPress Source Plugin
    participant SC as Shopify Connector
    participant SH as Shopify Admin API

    Merchant->>UI: Select source resources and start migration
    UI->>SaaS: Authorized migration request
    SaaS->>WP: Fetch selected source records
    WP-->>SaaS: Paginated WordPress / WooCommerce data
    SaaS->>SaaS: Normalize, validate, and preflight
    SaaS->>SC: Signed bounded import command
    SC->>SH: Admin GraphQL mutation
    SH-->>SC: Resource result or GraphQL error
    SC-->>SaaS: Job status and per-item result
    SaaS-->>UI: Progress, warnings, and errors
    Merchant->>UI: Review and approve publication
    UI->>SaaS: Publish approved content
    SaaS->>SC: Signed publish command
    SC->>SH: Publish / finalize resources
```

The sequence separates **preflight** from **Shopify writes**: invalid data is caught before a destination resource is changed. Import execution is bounded and resumable, while publication remains an explicit merchant decision.

## Component responsibilities

### WordPress source plugin

The plugin is the source medium. It is responsible for:

- Reading WordPress content
- Reading WooCommerce products and variations
- Reading product images and media
- Reading categories, tags, posts, and pages
- Reading available SEO metadata
- Reporting WordPress and WooCommerce capabilities
- Exposing authenticated, paginated REST endpoints

The plugin is not responsible for:

- Starting Shopify imports
- Calling Shopify GraphQL
- Creating Shopify products
- Creating redirects
- Managing import jobs
- Storing Shopify credentials
- Deciding when content should be published

The plugin should remain a read-only data source wherever possible.

### Migration Master SaaS

The SaaS is the control center and owns the migration workflow. It is responsible for:

- User and project authentication
- WordPress and Shopify connection state
- Resource selection
- Product and content preflight validation
- Shopify location selection
- Normalizing source data
- URL and redirect planning
- Batch sizing
- Import job creation
- Retry and idempotency decisions
- Progress and error reporting
- Publishing decisions
- SEO validation
- Billing and credit handling

All merchant controls should remain in the SaaS dashboard.

The SaaS must not expose the Shopify access token or channel secret to the browser.

### Shopify connector

The connector is the Shopify execution layer. It is responsible for:

- Shopify OAuth and offline sessions
- Shopify access-token storage
- Shopify Admin GraphQL requests
- Shopify product and variant writes
- Shopify media operations
- Shopify location queries
- Shopify inventory operations
- Shopify URL Redirect creation
- Shopify rate-limit handling
- Shared import-tick admission and capacity leases
- Connector-side import job persistence
- Shopify error reporting
- Idempotency and resource mappings

The connector executes commands received from the SaaS. It does not decide what should be migrated.

## Request flow

### 1. Connection setup

```text
Merchant
  → SaaS
  → WordPress plugin connection
  → Shopify OAuth
  → Shopify connector
```

The SaaS provisions the project and the signed channel. The connector stores the Shopify session. The channel secret is shared only between the SaaS and connector.

### 2. Source discovery

```text
SaaS
  → authenticated WordPress plugin request
  → source records returned
  → SaaS normalizes and caches records
```

The SaaS may use short-lived caching to avoid repeatedly querying WordPress or WooCommerce.

For large or resumable source crawls, the SaaS delegates background fetching to
a dedicated Cloudflare Worker and Workflow. The SaaS creates and deduplicates
the run, then sends one signed start request; the Worker fetches bounded
ten-page chunks, retries transient source failures, and commits idempotent page
checkpoints. Neon remains the durable run and snapshot truth. The browser never
calls the Worker or receives its authentication secret.

Source data access supports both WordPress plugin and WooCommerce REST API
sources:

- **WordPress plugin resources** (`posts`, `pages`, `categories`/terms): The
  Worker fetches using `sourceToken` (plugin token), authenticated with
  `X-Migration-Master-Token` against `wp-json/migration-master/v1/{path}`.
- **WooCommerce resources** (`products`, `customers`, `coupons`, `orders`): The
  Worker fetches using `wooConsumerKey`/`wooConsumerSecret`, authenticated with
  `Authorization: Basic` against `wp-json/wc/v3/{resource}`.

After each chunk the Worker calls `POST /api/ingestion/publish` on the SaaS to
publish the chunk's decompressed records. The SaaS builds a versioned snapshot
without removing the previous published snapshot. The SaaS publishes the
replacement only after verification. Neon Object Storage may store immutable
compressed source payloads, but its objects are deleted only after the snapshot
is verified and published or explicitly superseded; Neon retains the
authoritative completion and audit state. R2 remains a possible later store for
very large binary media.

### 3. Preflight

```text
SaaS
  → normalize selected products/content
  → validate required fields
  → validate URL mappings
  → validate Shopify constraints
  → show merchant a summary
```

Preflight happens before Shopify writes.

### 4. Import execution

```text
SaaS
  → creates a signed connector request
  → connector creates an import job
  → connector processes a bounded batch
  → connector records success/failure
  → SaaS polls job status
```

The SaaS creates batches of bounded size. The connector processes only the items authorized for that job.

Before writing to Shopify, the connector atomically acquires an import-tick lease across four dimensions: globally (12), per project connection (3), per Shopify store (3), and per import job (1). These leases live in Upstash Redis, expire automatically, and are released by their owner token after the tick. The per-job lease also prevents overlapping ticks from selecting the same pending items.

If capacity is exhausted, the connector returns `503 CAPACITY_EXCEEDED` with `Retry-After: 1`. The SaaS preserves this backpressure response, and the browser leaves the job running for a later retry. Other connector failures remain `502`. The browser keeps no more than three job ticks in flight; this is a burst-reduction measure, while the connector leases remain the cross-instance authority.

When shared Redis is unconfigured or unavailable, the connector uses conservative per-instance emergency limits rather than admitting unlimited work. This fallback bounds one connector instance but is not a global guarantee during a Redis outage. Neon remains the durable source of truth.

See [ADR-0003](../decisions/0003-shared-import-capacity.md) for the decision and alternatives.

### 5. Completion and publication

```text
SaaS
  → reviews job results
  → reports per-item errors
  → verifies redirects/media/SEO
  → publishes approved content
```

Content should generally be imported as drafts first.

## Database migration and deployment pipeline

Database changes and application deployment are promoted as one gated pipeline:

```text
SQL migration files
  -> development Neon: apply pending migrations
  -> development smoke test
  -> development schema and migration-history verification
  -> SHA-256 migration manifest artifact
  -> production approval (GitHub Environment)
  -> production Neon: verify target, apply pending migrations
  -> production read-only schema and history verification
  -> Vercel production build and deployment
```

`schema_migrations` records the filename and checksum of each completed migration. The runner skips already-applied files and rejects edits to an applied migration. The existing production schema is adopted through migration `020` using an explicit, schema-checked baseline that does not replay historical SQL; later migrations execute normally. The production job also compares the current files with the exact manifest tested in development, preventing unverified SQL from being promoted.

Development and production Neon databases must be separate. Production promotion uses a protected GitHub Environment with required reviewers. Write-capable smoke tests run only in development; production verification is read-only.

See [ADR-0002](../decisions/0002-migration-promotion-pipeline.md) for the decision, rejected alternatives, and required environment configuration. The operational flow is detailed in the [CI/CD pipeline system design](../../operations/ci-cd/CI-CD%20Pipeline%20System%20Design.md).

## Security boundaries

```text
Browser
  → SaaS authenticated session
  → SaaS server

SaaS
  → signed channel request
  → Shopify connector

Shopify connector
  → stored Shopify OAuth session
  → Shopify Admin GraphQL API
```

Security rules:

- Shopify tokens remain in the connector.
- Channel secrets remain server-side.
- Plugin tokens are used only for WordPress access.
- All SaaS-to-connector calls are HMAC authenticated.
- Import actions are project- and user-authorized.
- Resource mappings prevent duplicate Shopify resources.

## Ownership summary

| Area                        | Owner             |
| --------------------------- | ----------------- |
| User interface              | SaaS              |
| Source discovery orchestration | SaaS (control plane) and Cloudflare Worker (data plane) |
| Source discovery background fetching | Cloudflare Worker |
| Migration decisions         | SaaS              |
| Product selection           | SaaS              |
| Preflight validation        | SaaS              |
| Batch planning              | SaaS              |
| Retry decisions             | SaaS              |
| Import progress display     | SaaS              |
| Publishing decisions        | SaaS              |
| SEO and redirect planning   | SaaS              |
| WordPress plugin data access | WordPress plugin  |
| WooCommerce data access      | WordPress plugin / Cloudflare ingestion Worker |
| Shopify OAuth token storage | Shopify connector |
| Shopify GraphQL writes      | Shopify connector |
| Shopify rate-limit handling | Shopify connector |
| Import tick capacity        | Shopify connector |
| Connector job persistence   | Shopify connector |

## Current direct-import scope

The direct GraphQL path is resource-parameterised across products, collections, pages, articles, customers, coupons, and orders. Products retain their existing specialized pipeline for media and variants; the other resources use writer strategies selected by a resource registry. CSV export remains available as a separate fallback.

ADR-0001 records that the resource writers and SaaS-side parameterisation are implemented, but a live run against a real Shopify store and merchant re-authorisation for newly required scopes were still outstanding when the decision was recorded. Treat implementation status and live verification as separate concerns when reviewing the current code.

URL redirect planning belongs to the SaaS, while redirect execution belongs to the connector. Product media, SEO metafields, bulk GraphQL operations, and advanced retry and reconciliation require connector-side execution but are not responsibilities of the WordPress source plugin.

## Non-goals

This design does not make the WordPress plugin a second SaaS, a migration dashboard, or a Shopify import service. The plugin is deliberately a medium for authenticated source data, while the SaaS remains the authority for the entire migration process.
