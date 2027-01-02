# Migration System Design — Quick Guide

> A short orientation to the Migration Master architecture. For authoritative design details, read [WordPress to Shopify Migration System Design](WordPress%20to%20Shopify%20Migration%20System%20Design.md).

## The 30-second version

Migration Master is split into three main applications so that each one owns only the data and credentials it needs:

1. **WordPress source plugin** reads WordPress and WooCommerce content.
2. **Migration Master SaaS** controls the workflow, validation, billing, and user experience.
3. **Shopify connector** keeps Shopify access safe and executes Shopify GraphQL writes.
4. **Cloudflare ingestion Worker** runs long, resumable background source fetching while Vercel remains the control plane.

```mermaid
flowchart LR
    Browser[Browser] -->|User request| SaaS[Migration Master SaaS]
    SaaS -->|Read source data| WP[WordPress Source Plugin]
    WP -->|Content| SaaS
    SaaS -->|Signed command| Connector[Shopify Connector]
    Connector -->|Admin GraphQL| Shopify[Shopify Store]
    SaaS <-->|App state| Neon[(Neon)]
    Connector <-->|Shared connection state| Neon[(Neon)]
    SaaS -->|Signed run request| Worker[Cloudflare Worker / Workflow]
    Worker -->|Background source reads| WPP
    Worker -->|Run and snapshot state| Neon
    Worker -->|Immutable source payloads| NeonObjects[(Neon Object Storage)]
```

**Mental model:** the SaaS is the **control plane**, the plugin is the **source adapter**, and the connector is the **execution layer**.

## Which component should own a change?

| If the change is about...                         | Owner                   | Examples                                                    |
| ------------------------------------------------- | ----------------------- | ----------------------------------------------------------- |
| User experience or merchant controls              | SaaS                    | Resource selection, progress display, publication approval  |
| Migration policy                                  | SaaS                    | Preflight rules, batch planning, retry decisions, billing   |
| Reading WordPress plugin data             | WordPress plugin        | Posts, pages, categories/terms, capabilities          |
| Reading WooCommerce data             | WordPress plugin / Cloudflare ingestion Worker | Products, customers, coupons, orders          |
| Calling Shopify or storing Shopify OAuth tokens   | Shopify connector       | Product writes, media, inventory, redirects, rate limits    |
| Cross-system architecture or component boundaries | Design document and ADR | New execution layer, changed data ownership, new deployment |

When a feature seems to belong to two components, use this rule:

- **The SaaS decides.** It selects resources, validates them, decides the order, and decides when the result is published.
- **The connector executes.** It turns an authorized command into Shopify API operations and reports the outcome.
- **The plugin observes.** It exposes source data but does not initiate or control the destination migration.

## The migration journey

```mermaid
flowchart LR
    Connect[1. Connect source and destination] --> Discover[2. Discover source records]
    Discover --> Preflight[3. Normalize and validate]
    Preflight --> Import[4. Import in bounded batches]
    Import --> Review[5. Review results]
    Review --> Publish[6. Publish approved content]
```

### 1. Connect

The merchant authorizes the source WordPress site and the destination Shopify store. The SaaS creates project and channel state. The Shopify connector stores the Shopify OAuth session.

### 2. Discover

The SaaS requests selected content from the WordPress plugin through authenticated REST endpoints. The plugin returns paginated source data and reports its capabilities.

### 3. Normalize and preflight

The SaaS converts source-specific data into a common internal shape and checks required fields, Shopify constraints, URL mappings, and billing requirements. Preflight occurs before Shopify writes.

### 4. Import

The SaaS creates a bounded, authorized import command and sends it to the connector over a signed server-to-server channel. The connector selects the appropriate resource writer, calls Shopify Admin GraphQL, records per-item outcomes, and handles Shopify-specific errors and rate limits.

### 5. Review

The SaaS polls or receives job status and presents progress, warnings, and errors to the merchant. A failed item does not imply that the entire migration failed.

### 6. Publish

Imported content should generally remain a draft until the merchant reviews it. The SaaS owns the publish decision and sends the final command to the connector.

## Why the system is split this way

### The WordPress plugin does not need Shopify credentials

The plugin only reads the source site. Keeping it read-only reduces its attack surface and prevents source-site compromise from becoming direct access to the destination store.

### The browser does not receive Shopify or channel secrets

The browser talks only to the SaaS. The Shopify OAuth token stays in the connector, the channel secret stays server-side, and the database URL is never sent to the client.

### The SaaS remains the authority

The plugin and connector are adapters around different external systems. Neither should independently decide which resources to migrate, whether data is valid, how work is batched, or whether content should be published.

### Writes are bounded and idempotent

Migrations can contain many records and can be interrupted. Bounded batches limit memory and request size. Resource mappings and idempotent writes prevent retries from creating duplicate Shopify resources.

## Security boundaries at a glance

```text
Browser
  -- authenticated session --> SaaS server

SaaS server
  -- HMAC-signed request --> Shopify connector

Shopify connector
  -- stored OAuth session --> Shopify Admin API

WordPress plugin
  -- plugin token --> authenticated source REST endpoints only
```

Never put these values in browser code, logs, source control, screenshots, or documentation:

- Shopify access tokens
- Connector channel secrets
- WordPress plugin tokens
- Database URLs or Neon credentials

## Failure model

| Failure                     | Where it is handled | Expected behavior                                              |
| --------------------------- | ------------------- | -------------------------------------------------------------- |
| Source endpoint unavailable | SaaS                | Stop fetching and report a source-side error                   |
| Invalid source record       | SaaS preflight      | Reject or warn before any Shopify write                        |
| Shopify rate limit          | Connector           | Retry using Shopify-aware backoff                              |
| Partial batch failure       | Connector and SaaS  | Keep successful item outcomes and report failed items          |
| Duplicate command or retry  | Connector           | Use resource mappings and idempotency to avoid duplicates      |
| Publish request rejected    | SaaS and connector  | Preserve the imported draft and show the error                 |
| Interrupted large migration | SaaS job state      | Resume from persisted state rather than starting blindly again |

## Data flow summary

```text
WordPress data
  -> plugin REST response
  -> SaaS normalized records
  -> SaaS snapshots and job state in Neon
  -> signed connector command
  -> connector resource writer
  -> Shopify Admin GraphQL mutation
  -> connector job result
  -> SaaS progress and merchant-facing result
```

Neon holds durable application state. Cloudflare ingestion payloads may be
stored as immutable compressed objects in Neon Object Storage, but Neon remains
the authoritative run and snapshot store. Neither makes Shopify or WordPress
the source of truth for external resources.

## Where to look in the code

| Area                       | Primary location                                                |
| -------------------------- | --------------------------------------------------------------- |
| Main SaaS                  | `src/`                                                          |
| WordPress source connector | `wordpress-source-connector/`                                   |
| Shopify connector          | `migration-master-connector/`                                   |
| Ingestion Worker           | `migration-master-ingestion-worker/`                            |
| SQL migrations             | `db/migrations/`                                                |
| Architecture decisions     | `docs/architecture/decisions/`                                  |
| Detailed system design     | `docs/architecture/system-design/WordPress to Shopify Migration System Design.md` |

## Before changing the architecture

1. Read the [detailed system design](WordPress%20to%20Shopify%20Migration%20System%20Design.md) and relevant ADRs.
2. State which component should own the behavior.
3. Keep credentials on the server that needs them.
4. Define batching, retry, idempotency, and partial-failure behavior.
5. Update the system design for a major change and add an ADR when a significant decision is made.
6. Verify the complete path locally before any production Neon operation.
