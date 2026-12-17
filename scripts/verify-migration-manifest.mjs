/**
 * Compare the current migration manifest with the artifact tested in the
 * development environment. The generatedAt field is intentionally ignored.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const expectedFile = process.argv[2];
if (!expectedFile) {
  console.error(
    "Usage: node scripts/verify-migration-manifest.mjs <tested-manifest.json>",
  );
  process.exit(1);
}

const expected = JSON.parse(readFileSync(expectedFile, "utf8"));
const migrationsDir = path.join(process.cwd(), "db", "migrations");
const actual = readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => {
    const contents = readFileSync(
      path.join(migrationsDir, file),
      "utf8",
    ).replace(/\r\n/g, "\n");
    return {
      file,
      sha256: createHash("sha256").update(contents, "utf8").digest("hex"),
    };
  });

if (expected.version !== 1 || !Array.isArray(expected.migrations)) {
  throw new Error("Invalid migration manifest format");
}

if (JSON.stringify(actual) !== JSON.stringify(expected.migrations)) {
  console.error(
    "Current migrations differ from the development-tested artifact.",
  );
  console.error("Expected:", expected.migrations);
  console.error("Actual:  ", actual);
  process.exit(1);
}

console.log(
  `Migration manifest matches development artifact (${actual.length} files).`,
);
