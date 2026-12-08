-- One namespace per set of migrated items.
--
-- Direct product import used to bill under its own `shopify_products` resource,
-- separate from the `products` resource the WordPress -> Shopify CSV export bills
-- under. That meant the same products were charged for twice: once to download a
-- CSV, and again to write them straight into Shopify.
--
-- Both flows now bill under `products`, so ownership is the single record of
-- what a user has paid for. This re-keys the rows written by the old import
-- namespace onto that shared one, so nobody is charged again for products they
-- already paid to import. Rows that collide with an existing claim are dropped:
-- the item is already owned, which is the outcome being preserved.
--
-- Idempotent: re-running finds nothing left under the old namespace to move.
INSERT INTO exported_item_ownership
  (user_id, project, direction, resource, item_id, first_job_id, exported_at)
SELECT user_id, project, direction, 'products', item_id, first_job_id, exported_at
  FROM exported_item_ownership
 WHERE direction = 'wp_to_shopify'
   AND resource = 'shopify_products'
ON CONFLICT (user_id, project, direction, resource, item_id) DO NOTHING;

DELETE FROM exported_item_ownership
 WHERE direction = 'wp_to_shopify'
   AND resource = 'shopify_products';
