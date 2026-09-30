# WordPress to Shopify Migration System Design

## Purpose

This document describes the ownership and request flow for the WordPress-to-Shopify direct migration path. It is intentionally a concise system-design note, not an implementation guide.

## Core principle

> The Migration Master SaaS controls the migration workflow. The WordPress plugin provides source data. The Shopify connector securely executes Shopify operations.

```text
WordPress / WooCommerce
        │
        │ authenticated read-only source access
        ▼
WordPress Source Plugin
        │
        ▼
Migration Master SaaS
        │
        │ signed server-to-server requests
        ▼
Shopify Connector
        │
        │ Shopify OAuth session + Admin GraphQL API
        ▼
Shopify Store
```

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

### 5. Completion and publication

```text
SaaS
  → reviews job results
  → reports per-item errors
  → verifies redirects/media/SEO
  → publishes approved content
```

Content should generally be imported as drafts first.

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

| Area | Owner |
|---|---|
| User interface | SaaS |
| Migration decisions | SaaS |
| Product selection | SaaS |
| Preflight validation | SaaS |
| Batch planning | SaaS |
| Retry decisions | SaaS |
| Import progress display | SaaS |
| Publishing decisions | SaaS |
| SEO and redirect planning | SaaS |
| WordPress data access | WordPress plugin |
| WooCommerce data access | WordPress plugin |
| Shopify OAuth token storage | Shopify connector |
| Shopify GraphQL writes | Shopify connector |
| Shopify rate-limit handling | Shopify connector |
| Connector job persistence | Shopify connector |

## Current direct-import scope

The direct GraphQL path currently focuses on products, variants, pricing, and inventory. CSV export remains available as a separate fallback.

The following are separate phases rather than responsibilities of the WordPress plugin:

- Product media uploads
- SEO metafields
- URL Redirect creation
- Pages and blog content
- Bulk GraphQL operations
- Advanced retry and reconciliation

## Non-goals

This design does not make the WordPress plugin a second SaaS, a migration dashboard, or a Shopify import service. The plugin is deliberately a medium for authenticated source data, while the SaaS remains the authority for the entire migration process.
