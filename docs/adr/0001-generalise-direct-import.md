# ADR-0001: Generalising Direct Import Beyond Products

- **Status:** Accepted — implemented
- **Date:** 2026-10-01
- **Decision:** Option A, extended to all six resources with the three additional
  Shopify scopes granted up front
- **Scope:** Migration Master SaaS (`src/`) + Shopify Connector (`migration-master-connector/`)
- **Relates to:** `migration-master-connector/REVERSE_MIGRATION_PLAN.md` §Phase 3
- **Supersedes:** nothing

---

## Context

Direct import (WordPress → Shopify write) currently supports `products` only. The
question this ADR answers: can it be extended to pages, posts, categories and the
WooCommerce resources, and at what cost?

Short answer: **the architecture already supports it; the write path does not.**

### What is already resource-agnostic

| Layer | Evidence |
| --- | --- |
| `ImportJob.resource` | plain `TEXT` column, no CHECK constraint |
| `ResourceMapping` | unique on `(connectionId, resourceType, externalId)` — idempotency is per-resource by construction |
| Job lifecycle | `createImportJob`, `processImportJob`, `serializeJob`, `syncJobCounters` all accept `resource` as data |
| Billing | `ItemScope = {direction, resource}`; `quoteOwnedCredits` / `settleOwnedItemCredits` in `src/lib/credit-ownership.ts` are generic |
| **Shopify scopes** | `write_content` is already granted — covers pages, articles and blogs. Collections are **not** covered by it: Shopify requires `write_products` for `collectionCreate`/`collectionUpdate`. |

The scopes row is the most consequential finding: **pages and posts need no new
Shopify permissions, no merchant re-authorisation and no App Store review.**
Categories do need `write_products`, which the connector already held for the
products pipeline, so no new scope is required there either.
`write_customers` and `write_draft_orders` are *not* requested, so
customers and orders are a materially different proposition.

### What is hard-coded to products

| Site | File | Lines | Coupling |
| --- | --- | --- | --- |
| Connector route guard | `app/routes/api.mm.v1.imports.tsx` | 25 | `body.resource !== "products"` rejects every other resource |
| Connector write path | `app/services/import/import-jobs.server.ts` | 1785 | `importItem()` accepts `resource`, then ignores it; always calls `PRODUCT_EXISTS`, `PRODUCT_BY_HANDLE`, `productSet` |
| Connector media | same file | ~763–1160 | `attachProductMedia`, `ensureProductImages`, `attachVariantImages` |
| SaaS panel | `src/components/shopify-direct-import-panel.tsx` | 772 | filename, types, `STAGE_ORDER`, step copy |
| SaaS routes | `src/app/api/wordpress/migration/products/import/**` | 189 + 23 + 49 | path, `BATCH_SIZE`, product-shaped payload |
| Validation | `src/lib/migration-products.ts` | ~250 | `validateNormalizedProduct` is SKU / variant / price specific |
| Connector client | `src/lib/shopify-connector.ts` | 160 | `resource: "products"` in the type signature |

The `resource` parameter is already threaded end-to-end and simply discarded at
the dispatch point. This makes the work a **narrowing** of an existing seam
rather than an invention of a new abstraction.

---

## Decision

**Option A, extended to all six resources, with the missing scopes granted up front.**

The connector side is implemented:

- `app/services/import/resource-writer.ts` — the `ResourceWriter` contract
  (`resolve` → `write`, plus optional `reconcile`), where the job's `resource`
  finally selects a strategy.
- `app/services/import/writer-shared.ts` — retrying GraphQL caller,
  `userErrorMessage`, `nodeExists`, `checksum`.
- `app/services/import/writers/` — `collections`, `pages`, `articles`,
  `customers`, `coupons`, `orders`.
- `app/services/import/resource-registry.ts` — the single dispatch table; the
  `resource !== "products"` route guard now consults it.
- `write_discounts`, `write_customers` and `write_draft_orders` added to
  `shopify.app.migration-master-connector.toml`.

Products deliberately keep their existing pipeline: it settles media across
several ticks, which the writer contract does not yet model. Porting it is a
separate change so this work stays additive rather than a rewrite of code that
works.

Every new GraphQL document is validated against the pinned Admin schema by
`npm run verify:schema`, which now scans `writers/` as well. That check caught
four documents written from memory that do not exist or do not compile in
2026-07 (`collectionSet`, `pageByHandle`, `discountCodeNodes` +
`DiscountCodeNode.code`).

**Still outstanding:** the SaaS side is implemented too — the routes, catalog,
validation and panel are all parameterised by resource. What has *not* happened
is a live run: no writer has been executed against a real store, and merchants
have not yet re-authorised the three new scopes.

---

## Options considered

### Option A — Generalise first, then add Pages

Extract a `ResourceWriter` registry keyed by resource, a resource-parameterised
stage model, and rename the SaaS routes from `/products/import` to
`/[resource]/import`. Migrate products onto the new seam **unchanged**, then add
Pages as the first genuine second resource.

- Generalisation: **~2–3 days**
- Pages writer + UI: **~2 days**
- **Total ~4–5 days**

Pro: the abstraction is proven by the one resource already known to work, so a
regression in the product import surfaces immediately. Con: the first diff is pure
refactor with no merchant-visible gain.

### Option B — Add Pages only, duplicate the structure

Copy the panel and the routes, keyed to pages.

- **~2 days**

Pro: fastest route to a shipping feature. Con: two copies of a 772-line panel
diverge, and the credit-unification work (shared `ItemScope`, one atomic
settlement statement) has to be redone by hand for pages.

**Not recommended** — it re-introduces precisely the class of duplication that was
removed when direct import and CSV export were unified onto one credit path.

### Option C — Generalise and ship Pages + Categories + Posts together

- **~6–8 days**, largest single diff, no incremental validation.

Con: a poorly chosen abstraction is discovered only after three resources depend
on it.

### Option D — Defer (current state)

Keep products-only; the CSV export remains the path for every other resource.

- Zero risk, zero maintenance.
- "Direct import" stays a products-only feature, leaving the CSV round-trip as
  the only option for content — the weakest part of the WP → Shopify story.

---

## Recommendation

**Option A**, then Categories, then Posts.

The generalisation cost (~2–3 days) is roughly the same under any option, so
deferring it does not save time — it only defers the *proof* that the seam is
correct. The credit and billing layer is already resource-generic, so the marginal
cost of each resource after Option A is close to just the GraphQL writer.

---


## Resource-by-resource feasibility

Order follows `REVERSE_MIGRATION_PLAN.md` §Phase 3.

| # | Resource | Mutation | New scope? | Effort | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | Products | `productSet` | — | **done** | reference implementation |
| 2 | Pages | `pageCreate` | no (`write_content`) | ~2d | no variants, media or collections. Best effort-to-value ratio. |
| 3 | Categories | `collectionCreate` | no (`write_products`) | ~2–3d | see ordering risk below |
| 4 | Posts | `articleCreate` | no (`write_content`) | ~2–3d | requires a **target blog id** — adds a settings dimension |
| 5 | Customers | `customerCreate` | **yes** — `write_customers` | ~3d | Protected Customer Data approval needed for App Store distribution |
| 6 | Orders | `draftOrderCreate` | **yes** — `write_draft_orders` | ~3–4d | historical dates cannot be preserved faithfully; draft-order workaround only |

---

## Risks and unresolved questions

**These need answers before implementation starts — each one changes the shape of
the work more than the effort estimates suggest.**

### 1. Cross-resource ordering (blocking for Categories)

Categories must exist before the products that attach to them. Today
`attachProductCollections` creates collections on demand by handle, so a product
import is self-sufficient. Promoting categories to a first-class resource
introduces a race: a products job and a categories job running concurrently could
both create the same collection, or a product could attach to a collection that is
mid-creation.

Open question: keep on-demand creation as the primary path, or add an explicit
job-level dependency? Recommend keeping on-demand creation and treating
first-class categories as a convenience, not a prerequisite.

### 2. The stage model is product-shaped

`STAGE_ORDER = PRODUCT → MEDIA → VARIANTS → COLLECTIONS → DONE`. A page has no
MEDIA and no VARIANTS, and the panel's step copy is hard-coded to match.

Options: per-resource stage arrays (simple, but duplicates the copy) or a coarser
shared model (CONTENT → ATTACHMENTS → DONE). Recommend per-resource stage arrays
plus per-resource step copy, which makes the panel a renderer over config.

### 3. Validation is per-resource by nature

`validateNormalizedProduct` checks duplicate SKUs, Shopify's 2,048-variant limit
and compare-at pricing. A page validator shares almost nothing with it beyond the
concept of a required title and handle. This argues for a small shared validation
core with per-resource rules — a second refactor, deliberately separable from the
writer refactor.

### 4. Batch size is calibrated for products

Two sizes are in play and they disagree: `BATCH_SIZE = 25` in the SaaS route (items
posted per job) and `TICK_SIZE = 8` in the connector (items processed per poll).
Both are tuned around image upload cost. Pages are far cheaper per item, so ticks
will be under-filled and the client will poll more often than necessary. Expect
per-resource sizes, and a check that the two stay consistent per resource.

### 5. Posts require merchant configuration

Unlike pages, posts need a destination blog. This is the first resource that
cannot work without a selection or settings UI, so it carries UX work the others
do not.

### 6. Redirects and URL remapping

`REVERSE_MIGRATION_PLAN.md` §Content Fidelity calls for `redirectCreate` so old WP
URLs do not 404. This is not implemented for products either, but it matters far
more for pages and posts, which are typically linked from elsewhere. Decide
whether it is in scope for the first non-product resource.

**Resolved — implemented, in scope.** The split follows the ownership table in
`REVERSE_MIGRATION_PLAN.md`: the SaaS owns the *decision* to redirect, and the
connector owns the *execution*, because only the connector knows the handle
Shopify actually gave the new page (a requested handle that is already taken
comes back changed).

- **SaaS** — `createRedirects` lives in `destination_credentials` and is exposed
  by `GET/POST /api/wordpress/migration/import-settings` and a "Redirect old
  URLs" checkbox on the import panel. When it is on, the import route attaches
  `redirect: { from }` to each authorised item, where `from` is the path the old
  site served (`src/lib/import-redirects.ts`).
- **Connector** — `createRedirect` in `writer-shared.ts` reads the directive,
  looks the path up, and creates or repoints the Shopify redirect. It uses a
  store-relative target (`/pages/<handle>`, `/blogs/<blog>/<article>`,
  `/products/<handle>`) so the redirect survives a change of domain.
- **Scope** — `write_online_store_navigation` was added. It is a new scope, so
  merchants must re-authorise, the same trade-off the three scopes in this ADR
  already made. A rejected redirect is reported as a warning on the item; the
  content itself is still imported.

Redirects are **not** created for collections, customers, coupons or orders:
none of them have a public URL on the old site that a visitor would have used.

---

## Deliverables, should an option be chosen

- `RESOURCE_WRITERS` registry in the connector; `importItem` dispatching on `resource`
- Lift the `resource !== "products"` guard, with per-resource validation
- SaaS routes renamed to `[resource]/import/**`; panel parameterised by resource config
- Per-resource stage arrays and batch sizes
- Generalise `src/lib/wp-product-catalog.ts` into a resource-keyed catalog module
- Extend `scripts/verify-admin-queries.mjs` to assert the new mutations against the
  live Admin schema. This script already exists and would catch input-field
  mistakes of the kind recorded at `import-jobs.server.ts:74` (weight is no longer
  accepted by `ProductSetInput`).

---

## Effort summary

| | Generalise | Pages | + Categories | + Posts | + Customers | + Orders |
| --- | --- | --- | --- | --- | --- | --- |
| Option A | 2–3d | 2d | +2–3d | +2–3d | +3d | +3–4d |

Estimates assume the GraphQL writer is the bulk of the work. They exclude
merchant-facing QA, staging, and App Store review for customers/orders.
