# Migration Master

> **Before any task in this repo, read [`AGENTS.md`](AGENTS.md) first** — plus the architecture docs it links to. It is the authoritative repo instruction file and should be followed before any code changes.

**Content migration utility for moving between Shopify and WordPress.**

Migration Master moves products, orders, pages, blog posts, and images between
Shopify and WordPress/WooCommerce — in either direction — without the manual
CSV wrangling and broken image links that come with doing it by hand.

🔗 **[migrationmaster.online](https://migrationmaster.online)**
📖 **[Guides & walkthroughs](https://migrationmaster.online/blog)**

---

## What it does

- Connects directly to your Shopify store and WordPress site
- Migrates:
  - Products (with variants, images, and pricing)
  - Orders
  - Pages
  - Blog posts
  - Images
  - Coupons / discount codes
- Works in both directions: Shopify → WordPress and WordPress → Shopify

## Guides

- [How to Connect a Shopify Store to Migration Master](https://migrationmaster.online/blog/how-to-connect-shopify-to-migration-master)
- [How to Migrate Shopify Products to WordPress](https://migrationmaster.online/blog/how-to-migrate-shopify-products-to-wordpress)
- [How to Migrate Shopify Store Content to WordPress (Products, Orders, Pages, Images)](https://migrationmaster.online/blog/how-to-migrate-shopify-store-content-to-wordpress)

## Documentation

Architecture and operational documentation is organized under [`docs/`](docs/README.md):

- [System design quick guide](docs/architecture/system-design/Migration%20System%20Design%20Quick%20Guide.md)
- [Authoritative system design](docs/architecture/system-design/WordPress%20to%20Shopify%20Migration%20System%20Design.md)
- [Architecture decisions](docs/architecture/decisions/README.md)
- [CI/CD pipeline system design](docs/operations/ci-cd/CI-CD%20Pipeline%20System%20Design.md)

## Getting started

1. Go to [migrationmaster.online](https://migrationmaster.online)
2. Connect your source store (Shopify or WordPress)
3. Connect your destination site
4. Choose what to migrate and start the transfer

No plugin installation or manual export/import required.

## Shopify connector integration

The Shopify OAuth and Admin GraphQL layer lives in the separate repository:

https://github.com/rupam2234/migration-master-connector

It is deployed independently at `https://shopify.migrationmaster.online`. The main
Migration Master repository connects to it through `SHOPIFY_CONNECTOR_URL`; do not
copy the Shopify app into this repository. Both applications use the shared Neon
`migration_connections` record for project/channel state. Signed connector status
checks are sent server-to-server using the per-project channel secret, which is
never returned to the browser.

## Pricing

See current plans at [migrationmaster.online/#pricing](https://migrationmaster.online/#pricing).

## Support

Questions or issues — see the [FAQ](https://migrationmaster.online/#faq) or reach out via the site.

## License

Copyright (c) 2026 Migration Master. All Rights Reserved.

This software and associated documentation files (the "Software") are the
proprietary property of Migration Master ("the Owner"). The Software is made
available for internal use only and is not licensed for use, reproduction,
modification, distribution, sublicensing, or public disclosure by any other
party.

No permission is granted to any person to:
  - Copy, modify, merge, publish, or create derivative works of the Software
  - Distribute, sublicense, sell, rent, lease, or otherwise transfer copies
    of the Software
  - Reverse engineer, decompile, or disassemble the Software, except where
    such restriction is prohibited by applicable law
  - Use the Software for any purpose other than as authorized in writing by
    the Owner

All rights, title, and interest in and to the Software, including all
associated intellectual property rights, remain exclusively with the Owner.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE, AND NONINFRINGEMENT. IN NO EVENT SHALL THE
OWNER BE LIABLE FOR ANY CLAIM, DAMAGES, OR OTHER LIABILITY ARISING FROM THE
USE OF THE SOFTWARE.

Unauthorized use, copying, or distribution of this Software, or any portion
of it, may result in civil and criminal penalties and will be prosecuted to
the maximum extent possible under law.

For licensing inquiries, contact: rupam.krishna999@gmail.com
