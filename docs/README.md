# Migration Master documentation

This directory is the documentation root for the Migration Master SaaS and its
shared architecture. Component-specific documentation remains with the
component it describes.

## Architecture

- [`architecture/system-design/Migration System Design Quick Guide.md`](architecture/system-design/Migration%20System%20Design%20Quick%20Guide.md) — concise orientation to the system and component ownership.
- [`architecture/system-design/WordPress to Shopify Migration System Design.md`](architecture/system-design/WordPress%20to%20Shopify%20Migration%20System%20Design.md) — authoritative system design.
- [`architecture/decisions/README.md`](architecture/decisions/README.md) — index of architecture decision records (ADRs).

## Operations

- [`operations/ci-cd/CI-CD Pipeline System Design.md`](operations/ci-cd/CI-CD%20Pipeline%20System%20Design.md) — continuous integration, database promotion, deployment, and operational boundaries.

## Component documentation

The following documents are intentionally kept within their component boundaries:

- `migration-master-connector/README.md` — Shopify connector overview and developer guide.
- `migration-master-connector/docs/API_INTEGRATION.md` — SaaS-to-connector API contract.
- `migration-master-connector/REVERSE_MIGRATION_PLAN.md` — connector-side migration plan.
- `wordpress-source-connector/README.md` — WordPress source plugin overview.

The connector and plugin are independently deployable components. Their local
documentation must not be copied into this shared tree because that would imply
a shared release and ownership boundary.
