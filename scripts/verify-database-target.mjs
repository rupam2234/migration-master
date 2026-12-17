/**
 * Fail before a database operation if the connection does not match the
 * explicitly expected environment. Only hostnames are printed; credentials
 * and query parameters are never included.
 *
 * Required environment:
 *   DATABASE_URL
 *   DATABASE_TARGET             development | production
 *   EXPECTED_DATABASE_HOST
 * Optional:
 *   DISALLOWED_DATABASE_HOSTS   comma-separated hostnames
 */
import { loadDatabaseEnv } from "./db-env.mjs";

loadDatabaseEnv();

const databaseUrl = process.env.DATABASE_URL;
const target = process.env.DATABASE_TARGET;
const expectedHost = process.env.EXPECTED_DATABASE_HOST;

if (!databaseUrl) throw new Error("DATABASE_URL is required");
if (!target) throw new Error("DATABASE_TARGET is required");
if (!["development", "production"].includes(target)) {
  throw new Error("DATABASE_TARGET must be development or production");
}
if (!expectedHost) throw new Error("EXPECTED_DATABASE_HOST is required");

const actualHost = new URL(databaseUrl).hostname;
if (actualHost !== expectedHost) {
  throw new Error(
    `Refusing ${target} database: expected host ${expectedHost}, got ${actualHost}`,
  );
}

const disallowedHosts = (process.env.DISALLOWED_DATABASE_HOSTS ?? "")
  .split(",")
  .map((host) => host.trim())
  .filter(Boolean);

if (disallowedHosts.includes(actualHost)) {
  throw new Error(
    `Refusing ${target} database: host ${actualHost} is explicitly disallowed`,
  );
}

console.log(`Database target verified: ${target} (${actualHost})`);
