import { describe, expect, it, vi } from "vitest";

import {
  buildChunkKey,
  createNeonObjectStorage,
  createPayloadStorageFromEnv,
  gzipJson,
  sha256Hex,
} from "../src/storage";

describe("Neon Object Storage payloads", () => {
  it("requires complete secure storage configuration", () => {
    const valid = {
      NEON_STORAGE_BUCKET: "migration-master-ingestion",
      NEON_STORAGE_ENDPOINT:
        "https://br-blue-hat-ai64ajw1.storage.c-4.us-east-1.aws.neon.tech",
      NEON_STORAGE_REGION: "us-east-1",
      NEON_STORAGE_ACCESS_KEY_ID: "access-key",
      NEON_STORAGE_SECRET_ACCESS_KEY: "secret-key",
    };

    expect(() => createPayloadStorageFromEnv(valid)).not.toThrow();
    expect(() =>
      createPayloadStorageFromEnv({ ...valid, NEON_STORAGE_BUCKET: "" }),
    ).toThrow("NEON_STORAGE_BUCKET is required");
    expect(() =>
      createPayloadStorageFromEnv({
        ...valid,
        NEON_STORAGE_ENDPOINT: "http://example.com",
      }),
    ).toThrow("NEON_STORAGE_ENDPOINT must use HTTPS");
  });

  it("builds immutable chunk keys", () => {
    expect(buildChunkKey("1b0f89a7-1f92-4f24-9c05-77bbcbce36d1", 12)).toBe(
      "runs/1b0f89a7-1f92-4f24-9c05-77bbcbce36d1/chunks/00000012.json.gz",
    );
  });

  it("rejects invalid run IDs and chunk numbers", () => {
    expect(() => buildChunkKey("not-a-uuid", 0)).toThrow("Invalid run ID");
    expect(() =>
      buildChunkKey("1b0f89a7-1f92-4f24-9c05-77bbcbce36d1", -1),
    ).toThrow("Invalid chunk number");
  });

  it("compresses JSON and calculates a checksum", async () => {
    const compressed = await gzipJson({ items: [{ id: 1 }] });
    const checksum = await sha256Hex(compressed);

    expect(compressed.byteLength).toBeGreaterThan(0);
    expect(checksum).toMatch(/^[0-9a-f]{64}$/);
  });

  it("uploads, retrieves, and deletes an object", async () => {
    const body = new TextEncoder().encode("payload");
    const getResult = {
      Body: {
        async transformToByteArray() {
          return body;
        },
      },
    };
    const send = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(getResult)
      .mockResolvedValueOnce(undefined);
    const storage = createNeonObjectStorage(
      {
        bucket: "migration-master-ingestion",
        endpoint: "https://example.storage.neon.tech",
        region: "us-east-1",
        accessKeyId: "access-key",
        secretAccessKey: "secret-key",
      },
      { send },
    );

    await storage.put({
      key: "runs/example/chunks/00000000.json.gz",
      body,
      contentType: "application/gzip",
      checksum: "abc123",
    });
    expect(await storage.get("runs/example/chunks/00000000.json.gz")).toEqual(
      body,
    );
    await storage.delete("runs/example/chunks/00000000.json.gz");

    expect(send).toHaveBeenCalledTimes(3);
  });

  it("accepts an identical immutable object after a precondition failure", async () => {
    const body = new TextEncoder().encode("payload");
    const checksum = await sha256Hex(body);
    const send = vi
      .fn()
      .mockRejectedValueOnce({ name: "PreconditionFailed" })
      .mockResolvedValueOnce({
        Body: {
          async transformToByteArray() {
            return body;
          },
        },
      });
    const storage = createNeonObjectStorage(
      {
        bucket: "migration-master-ingestion",
        endpoint: "https://example.storage.neon.tech",
        region: "us-east-1",
        accessKeyId: "access-key",
        secretAccessKey: "secret-key",
      },
      { send },
    );

    await storage.put({
      key: "runs/example/chunks/00000000.json.gz",
      body,
      contentType: "application/gzip",
      checksum,
    });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("retries throttled storage requests", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce({ name: "SlowDown" })
      .mockResolvedValueOnce(undefined);
    const storage = createNeonObjectStorage(
      {
        bucket: "migration-master-ingestion",
        endpoint: "https://example.storage.neon.tech",
        region: "us-east-1",
        accessKeyId: "access-key",
        secretAccessKey: "secret-key",
      },
      { send },
    );

    await storage.put({
      key: "runs/example/chunks/00000000.json.gz",
      body: new Uint8Array([1]),
      contentType: "application/gzip",
      checksum: "abc123",
    });

    expect(send).toHaveBeenCalledTimes(2);
  });
});
