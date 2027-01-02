import assert from "node:assert/strict";
import { test } from "node:test";

const source = await import("../src/lib/import-intent.ts");

test("computeImportRequestHash is deterministic", () => {
  const input = {
    userId: "085ea30d-a5ab-49c8-a4fa-fe18ad615a58",
    projectId: "42",
    sourceConnectionId: "src-conn-1",
    destinationConnectionId: "dst-conn-1",
    resource: "products",
    selectedIds: ["item-1", "item-2"],
    inventoryLocationId: "loc-1",
    blogId: "blog-1",
  };
  const first = source.computeImportRequestHash(input);
  const second = source.computeImportRequestHash(input);
  assert.equal(first, second);
  assert.match(first, /^[0-9a-f]{64}$/);
});

test("computeImportRequestHash differs when selectedIds change", () => {
  const base = {
    userId: "user-1",
    projectId: "proj-1",
    sourceConnectionId: "src-1",
    destinationConnectionId: "dst-1",
    resource: "products",
    selectedIds: ["item-1"],
    inventoryLocationId: null,
    blogId: null,
  };
  const a = source.computeImportRequestHash(base);
  const b = source.computeImportRequestHash({
    ...base,
    selectedIds: ["item-1", "item-2"],
  });
  assert.notEqual(a, b);
});

test("computeImportRequestHash is order-insensitive for selectedIds", () => {
  const a = source.computeImportRequestHash({
    userId: "user-1",
    projectId: "proj-1",
    sourceConnectionId: "src-1",
    destinationConnectionId: "dst-1",
    resource: "products",
    selectedIds: ["item-1", "item-2"],
    inventoryLocationId: null,
    blogId: null,
  });
  const b = source.computeImportRequestHash({
    userId: "user-1",
    projectId: "proj-1",
    sourceConnectionId: "src-1",
    destinationConnectionId: "dst-1",
    resource: "products",
    selectedIds: ["item-2", "item-1"],
    inventoryLocationId: null,
    blogId: null,
  });
  assert.equal(a, b);
});

test("computeImportRequestHash differs when blogId changes", () => {
  const base = {
    userId: "user-1",
    projectId: "proj-1",
    sourceConnectionId: "src-1",
    destinationConnectionId: "dst-1",
    resource: "articles",
    selectedIds: ["item-1"],
    inventoryLocationId: null,
    blogId: "blog-a",
  };
  const a = source.computeImportRequestHash(base);
  const b = source.computeImportRequestHash({
    ...base,
    blogId: "blog-b",
  });
  assert.notEqual(a, b);
});

test("computeImportRequestHash differs when inventoryLocationId changes", () => {
  const base = {
    userId: "user-1",
    projectId: "proj-1",
    sourceConnectionId: "src-1",
    destinationConnectionId: "dst-1",
    resource: "products",
    selectedIds: ["item-1"],
    inventoryLocationId: "loc-a",
    blogId: null,
  };
  const a = source.computeImportRequestHash(base);
  const b = source.computeImportRequestHash({
    ...base,
    inventoryLocationId: "loc-b",
  });
  assert.notEqual(a, b);
});

test("computeImportRequestHash treats null and empty location the same", () => {
  const base = {
    userId: "user-1",
    projectId: "proj-1",
    sourceConnectionId: "src-1",
    destinationConnectionId: "dst-1",
    resource: "products",
    selectedIds: ["item-1"],
    blogId: null,
  };
  const a = source.computeImportRequestHash({ ...base, inventoryLocationId: null });
  const b = source.computeImportRequestHash({ ...base, inventoryLocationId: "" });
  assert.equal(a, b);
});
