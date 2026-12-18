# Architecture Decision Records

Records of technical decisions, their context, and the options considered.
An ADR is **proposed** until a decision is made, and is updated in place rather
than rewritten — the reasoning and the rejected options are the point.

## Index

| #                                            | Title                                      | Status                 | Date       |
| -------------------------------------------- | ------------------------------------------ | ---------------------- | ---------- |
| [0001](0001-generalise-direct-import.md)     | Generalising Direct Import Beyond Products | Accepted — implemented | 2026-10-01 |
| [0002](0002-migration-promotion-pipeline.md) | Database Migration Promotion Pipeline      | Accepted — implemented | 2026-12-17 |
| [0003](0003-shared-import-capacity.md)       | Shared Import Tick Capacity                | Accepted — implemented | 2026-12-17 |
| [0004](0004-cloudflare-source-ingestion.md)  | Cloudflare Source Ingestion                | Accepted — implemented | 2026-12-18 |

## Related documents

- `migration-master-connector/REVERSE_MIGRATION_PLAN.md` — the connector-side plan
  that ADR-0001 builds on (§Phase 3 lists the resource writers).
- `docs/architecture/system-design/Migration System Design Quick Guide.md` — quick orientation to
  component ownership, migration flow, security boundaries, and failure handling.
- `docs/architecture/system-design/WordPress to Shopify Migration System Design.md` — overall system
  architecture and authoritative design details.
- `docs/operations/ci-cd/CI-CD Pipeline System Design.md` — delivery topology,
  promotion gates, operational failure behavior, and component release boundaries.
- `.github/workflows/database-migrations.yml` — development verification,
  protected production promotion, and post-migration Vercel deployment.
