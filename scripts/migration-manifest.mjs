/**
 * Produce a deterministic manifest of migration filenames and SHA-256 hashes.
 * The development job uploads this artifact; the production job compares its
 * locally generated manifest with that artifact before applying anything.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const outputFile = process.argv[2];
if (!outputFile) {
  console.error("Usage: node scripts/migration-manifest.mjs <output.json>");
  process.exit(1);
}

const migrationsDir = path.join(process.cwd(), "db", "migrations");
const files = readdirSync(migrationsDir)
  .filter((file) => file.endsWith(".sql"))
  .sort();

const migrations = files.map((file) => {
  const contents = readFileSync(path.join(migrationsDir, file), "utf8").replace(
    /\r\n/g,
    "\n",
  );
  return {
    file,
    sha256: createHash("sha256").update(contents, "utf8").digest("hex"),
  };
});

const manifest = {
  version: 1,
  generatedAt: new Date().toISOString(),
  migrations,
};

const output = `${JSON.stringify(manifest, null, 2)}\n`;
writeFileSync(outputFile, output, "utf8");
process.stdout.write(output);
console.log(`Migration manifest written to ${outputFile}.`);
process.exitCode = 0;
