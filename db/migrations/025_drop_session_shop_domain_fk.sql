-- The connector owns shopify."Session" (Prisma-managed, connector-side). The FK
-- session_shop_domain_fk referenced shopify_connections(shop_domain) and was
-- applied out-of-band in the shared database. It contradicts the documented
-- ownership model in which the SaaS owns shopify_connections and the reverse
-- flow (migration_connections) never creates a legacy shopify_connections row,
-- so OAuth session upserts failed for new migration projects with P2003.
--
-- This migration drops the constraint and is idempotent (a no-op once the
-- constraint is already gone). The reverse flow channel state remains
-- migration_connections destination_status and project deletion still removes
-- the session explicitly via the delete-project route.

ALTER TABLE shopify."Session"
    DROP CONSTRAINT IF EXISTS session_shop_domain_fk;
