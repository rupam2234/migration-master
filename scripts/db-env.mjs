import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Load a local environment file only when the process has no DATABASE_URL.
 * CI supplies DATABASE_URL explicitly and must never be overridden by a local file.
 */
export function loadDatabaseEnv() {
  if (process.env.DATABASE_URL) return;

  for (const file of [".env.local", ".env"]) {
    const fullPath = path.join(process.cwd(), file);
    if (!existsSync(fullPath)) continue;

    try {
      process.loadEnvFile(fullPath);
    } catch (error) {
      throw new Error(`Could not load ${file}: ${error.message}`);
    }

    if (process.env.DATABASE_URL) return;
  }
}
