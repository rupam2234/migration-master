import { createHash } from "crypto";

/**
 * Canonical hash of every setting that affects the outcome of an import.
 *
 * Used as the `request_hash` on `import_intents` so that reusing a client
 * idempotency key for a different request is detected and rejected with 409.
 *
 * selectedIds are sorted so order never causes a false mismatch.
 */
export function computeImportRequestHash(input: {
  userId: string;
  projectId: string;
  sourceConnectionId: string;
  destinationConnectionId: string;
  resource: string;
  selectedIds: string[];
  inventoryLocationId: string | null;
  blogId: string | null;
}): string {
  const canonical = [
    input.userId,
    input.projectId,
    input.sourceConnectionId,
    input.destinationConnectionId,
    input.resource,
    [...input.selectedIds].sort().join(","),
    input.inventoryLocationId ?? "",
    input.blogId ?? "",
  ].join("\n");
  return createHash("sha256").update(canonical).digest("hex");
}
