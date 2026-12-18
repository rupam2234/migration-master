# Migration Master Ingestion Worker

Cloudflare Worker and Workflow that run bounded source ingestion outside the
Vercel request lifecycle.

## Ownership

- Vercel/SaaS: authenticate the merchant, decide what to ingest, create and
  deduplicate runs, display progress, request cancellation, and decide when a
  verified snapshot is published.
- Cloudflare Worker: authenticate the SaaS, execute the Workflow, fetch source
  pages, retry transient failures, commit pages idempotently, and report
  progress.
- Neon: durable run, page-commit, and versioned-snapshot truth.
- Neon Object Storage: private, branch-scoped immutable source-payload storage.
  Object deletion never changes the authoritative Neon run/snapshot state.
- Shopify connector: the only component allowed to hold Shopify credentials and
  execute Shopify GraphQL writes.

## Local setup

```bash
npm install
cp .dev.vars.example .dev.vars
npm run check
npm run dev
```

`/health` is unauthenticated. Every other route requires the signed headers
used by `src/auth.ts`:

```text
X-MM-Ingestion-Signature: <hex HMAC-SHA256>
X-MM-Ingestion-Timestamp: <unix seconds>
X-MM-Ingestion-Nonce: <unique 16-128 character value>
```

The signed canonical request is:

```text
METHOD\nPATH\nTIMESTAMP\nNONCE\nSHA256(BODY)
```

The nonce is consumed atomically in Upstash Redis. Replay protection fails
closed with HTTP 503 if Redis is unavailable.

## Deployment

```bash
# Production Worker (main Neon branch)
npx wrangler deploy
npx wrangler secret put INGESTION_AUTH_SECRET
npx wrangler secret put DATABASE_URL
npx wrangler secret put UPSTASH_REDIS_REST_URL
npx wrangler secret put UPSTASH_REDIS_REST_TOKEN
npx wrangler secret put NEON_STORAGE_ACCESS_KEY_ID
npx wrangler secret put NEON_STORAGE_SECRET_ACCESS_KEY

# Development Worker (ci-development Neon branch)
npx wrangler deploy --env development
npx wrangler secret put --env development INGESTION_AUTH_SECRET
npx wrangler secret put --env development DATABASE_URL
npx wrangler secret put --env development UPSTASH_REDIS_REST_URL
npx wrangler secret put --env development UPSTASH_REDIS_REST_TOKEN
npx wrangler secret put --env development NEON_STORAGE_ACCESS_KEY_ID
npx wrangler secret put --env development NEON_STORAGE_SECRET_ACCESS_KEY
```

Use separate staging and production Workers, secrets, Neon branches, and object
storage buckets. Cloudflare Workflow names are unique per account, so the
production Workflow is `migration-master-ingestion` and the development
Workflow is `migration-master-ingestion-development`. The Vercel application
receives the Worker URL, the shared ingestion secret, and
`CLOUDFLARE_INGESTION_DATABASE_URL` for server-side ownership checks. That
database URL points to `ci-development` in Development and `main` in
Production/Preview, matching the selected Worker. The application must not
receive a Cloudflare administration token.

The environment matrix is:

| Environment | Worker                                   | Neon branch      | Object Storage endpoint         |
| ----------- | ---------------------------------------- | ---------------- | ------------------------------- |
| Production  | `migration-master-ingestion`             | `main`           | main branch endpoint            |
| Development | `migration-master-ingestion-development` | `ci-development` | `br-blue-hat-ai64ajw1` endpoint |

Only the Development environment currently has a provisioned bucket and scoped
credential. Production and Preview continue to use the production Worker; the
Vercel Development environment alone points to the development Worker.

## Neon Object Storage retention

Payloads are compressed JSON chunks addressed by immutable keys under a
run/snapshot prefix. The storage credential is branch-scoped and has only
`storage:read` and `storage:write`; it is not a database credential and does
not grant access to other Neon branches. Cleanup removes objects only after the
associated migration is complete and the snapshot has been verified or
explicitly superseded. Neon keeps the durable status and audit record after
objects are deleted.

The development bucket is `migration-master-ingestion` on the `ci-development`
Neon branch. The production bucket uses the main branch and must be provisioned
and verified through the repository's gated production workflow before the
production storage credential is installed or production payload writes are
enabled.
