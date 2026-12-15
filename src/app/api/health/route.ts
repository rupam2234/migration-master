import { NextResponse } from "next/server";
import dns from "node:dns";
import { getRedisClient, pool } from "@/lib";

export const dynamic = "force-dynamic";

/** Hostname only — never include credentials or query params in output. */
function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

/** Resolve a hostname with the system resolver (what fetch uses). */
function dnsCheck(host: string | null): Promise<{ ok: boolean; error?: string }> {
  if (!host) return Promise.resolve({ ok: false, error: "no host" });
  return new Promise((resolve) => {
    dns.lookup(host, (err, address) => {
      if (err) resolve({ ok: false, error: err.code });
      else resolve({ ok: true });
    });
  });
}

/** Pull the most useful error detail out of a (possibly nested) fetch failure. */
function errorDetail(error: unknown): string {
  // Walk the cause chain to the root — Neon/undici wrap network errors as
  // "fetch failed" -> TypeError -> { code: "ENOTFOUND" } etc.
  let current: unknown = error;
  const seen = new Set<unknown>();
  const parts: string[] = [];
  while (current && !seen.has(current)) {
    seen.add(current);
    const err = current as {
      message?: string;
      code?: string;
      cause?: unknown;
      errors?: unknown[];
    };
    const code = err.code ? `${err.code}: ` : "";
    if (err.message) parts.push(`${code}${err.message}`);
    if (err.errors) parts.push(JSON.stringify(err.errors).slice(0, 200));
    current = err.cause;
  }
  return parts.join(" <- ").slice(0, 500) || String(error);
}

async function checkDb() {
  const started = Date.now();
  const host = hostOf(process.env.DATABASE_URL);
  const dns = await dnsCheck(host);
  try {
    await pool.query("SELECT 1");
    return {
      ok: true,
      host,
      dns,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      ok: false,
      host,
      dns,
      latencyMs: Date.now() - started,
      error: errorDetail(error),
    };
  }
}

async function checkRedis() {
  const started = Date.now();
  const url =
    process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const host = hostOf(url);
  try {
    const client = await getRedisClient();
    const key = `health:probe:${Date.now()}`;
    await client.set(key, "1", { EX: 30 });
    const value = await client.get(key);
    await client.del(key);
    if (value !== "1") throw new Error("probe round-trip mismatch");
    return {
      ok: true,
      host,
      latencyMs: Date.now() - started,
    };
  } catch (error) {
    return {
      ok: false,
      host,
      latencyMs: Date.now() - started,
      error: errorDetail(error),
    };
  }
}

export async function GET() {
  const [db, redis] = await Promise.all([checkDb(), checkRedis()]);
  const ok = db.ok && redis.ok;

  return NextResponse.json(
    {
      ok,
      status: ok ? "healthy" : "degraded",
      timestamp: new Date().toISOString(),
      services: { db, redis },
    },
    { status: ok ? 200 : 503 },
  );
}