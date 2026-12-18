# ADR-0003: Shared Import Tick Capacity

- **Status:** Accepted — implemented
- **Date:** 2026-12-17
- **Decision:** Use Upstash Redis leases in the Shopify connector to bound active import ticks globally, per project connection, per Shopify store, and per import job.
- **Scope:** Migration Master Shopify Connector and SaaS direct-import tick path

## Context

A direct-import tick processes at most eight import items and runs up to three item
writers concurrently. The tick itself is bounded, but the browser could request
ticks for every active job at once. Multiple merchants and browser tabs could
therefore create a fan-out of Shopify writes larger than the connector's internal
per-tick bound.

The connector is the correct enforcement point because it owns the Shopify OAuth
session and performs the actual writes. The SaaS remains responsible for deciding
which jobs to advance and for presenting progress; it cannot safely enforce a
global limit across connector instances. Neon remains the durable source of
truth for jobs, item state, mappings, and billing.

Capacity admission also differs from the SaaS's existing request-collapsing
locks. A request-collapsing lock is an optimization and may fail open. A
capacity limit is a safety control and must not fail open without a replacement
bound.

## Decision

Use Upstash Redis sorted-set leases with a unique owner token and expiration
score. One Lua script atomically removes expired entries, checks all four
dimensions, and acquires all dimensions together:

| Dimension                 |           Limit |
| ------------------------- | --------------: |
| Global connector capacity | 12 active ticks |
| Project connection        |  3 active ticks |
| Shopify store             |  3 active ticks |
| Import job                |   1 active tick |

A lease is released only by its owner token. A 90-second lease score and Redis
key expiry recover capacity after a crashed or terminated request. Redis is used
only for ephemeral admission state; no import progress or billing state moves
from Neon to Redis.

When a dimension is full, the connector returns HTTP 503 with
`CAPACITY_EXCEEDED` and `Retry-After: 1`. The SaaS preserves this response
instead of converting it to 502, and the browser treats it as temporary
backpressure. The browser also keeps at most three job ticks in flight.

Configure Upstash with either `KV_REST_API_URL` and `KV_REST_API_TOKEN` or
`UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. If shared Redis is
unconfigured or temporarily unavailable, the connector uses conservative
per-instance emergency limits (4 global, 2 per connection, 2 per store, and 1
per job). The emergency fallback is intentionally not presented as a global
guarantee during a Redis outage.

## Alternatives considered

### Enforce limits only in the SaaS

Rejected because browser traffic can span SaaS and connector instances, and the
SaaS does not know whether another request has acquired connector capacity. It
also does not own the Shopify write boundary.

### Store capacity leases in Neon

Rejected because admission would add database contention and transactional
complexity for short-lived coordination state. Neon is already the durable
system of record and is better suited to item claims and job state.

### Use Cloudflare Queues or Workers

Rejected for this increment. The current browser-driven tick path needs
admission control, not a durable asynchronous worker topology. Durable workers,
atomic PostgreSQL item claims, and streaming source ingestion remain separate
later work.

### Fail open when Redis is unavailable

Rejected because an outage would remove the platform-wide safety ceiling at
exactly the time traffic may be elevated. The emergency limiter reduces risk
without claiming cross-instance consistency.

## Consequences

- Connector instances share one global admission ceiling when Upstash is
  configured.
- A single import job cannot have overlapping ticks, preventing duplicate
  selection of pending items.
- Capacity pressure is distinguishable from import or Shopify failure.
- Redis unavailability degrades to conservative local protection rather than
  unlimited execution.
- Redis commands occur once per tick admission and once per release, not once
  per imported item.
- The browser's three-in-flight cap reduces burst size but is not the
  platform-wide authority.
