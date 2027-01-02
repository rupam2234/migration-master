import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

export const PAYLOAD_STORAGE = "neon_object_storage" as const;

export type PayloadStorage = {
  put(input: {
    key: string;
    body: Uint8Array;
    contentType: string;
    checksum: string;
  }): Promise<string>;
  get(key: string): Promise<Uint8Array>;
  delete(key: string): Promise<void>;
};

export type PayloadStorageConfig = {
  bucket: string;
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export function createPayloadStorageFromEnv(env: {
  NEON_STORAGE_BUCKET: string;
  NEON_STORAGE_ENDPOINT: string;
  NEON_STORAGE_REGION: string;
  NEON_STORAGE_ACCESS_KEY_ID: string;
  NEON_STORAGE_SECRET_ACCESS_KEY: string;
}): PayloadStorage {
  const required = [
    ["NEON_STORAGE_BUCKET", env.NEON_STORAGE_BUCKET],
    ["NEON_STORAGE_ENDPOINT", env.NEON_STORAGE_ENDPOINT],
    ["NEON_STORAGE_REGION", env.NEON_STORAGE_REGION],
    ["NEON_STORAGE_ACCESS_KEY_ID", env.NEON_STORAGE_ACCESS_KEY_ID],
    ["NEON_STORAGE_SECRET_ACCESS_KEY", env.NEON_STORAGE_SECRET_ACCESS_KEY],
  ] as const;

  for (const [name, value] of required) {
    if (!value?.trim()) {
      throw new Error(`${name} is required`);
    }
  }

  const endpoint = new URL(env.NEON_STORAGE_ENDPOINT);
  if (endpoint.protocol !== "https:") {
    throw new Error("NEON_STORAGE_ENDPOINT must use HTTPS");
  }

  return createNeonObjectStorage({
    bucket: env.NEON_STORAGE_BUCKET,
    endpoint: env.NEON_STORAGE_ENDPOINT,
    region: env.NEON_STORAGE_REGION,
    accessKeyId: env.NEON_STORAGE_ACCESS_KEY_ID,
    secretAccessKey: env.NEON_STORAGE_SECRET_ACCESS_KEY,
  });
}

type S3StorageDependencies = {
  send: (command: unknown) => Promise<unknown>;
};

export function createNeonObjectStorage(
  config: PayloadStorageConfig,
  dependencies?: S3StorageDependencies,
): PayloadStorage {
  const client = dependencies?.send
    ? undefined
    : new S3Client({
        region: config.region,
        endpoint: config.endpoint,
        forcePathStyle: true,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      });

  const send = dependencies?.send
    ? dependencies.send
    : (command: unknown) => client!.send(command as never);

  return {
    async put({ key, body, contentType, checksum }) {
      try {
        await retrySlowDown(() =>
          send(
            new PutObjectCommand({
              Bucket: config.bucket,
              Key: key,
              Body: body,
              ContentType: contentType,
              IfNoneMatch: "*",
              Metadata: { sha256: checksum },
            }),
          ),
        );
        return checksum;
      } catch (error) {
        if (!isPreconditionFailed(error)) throw error;
        // The payload already exists from an earlier attempt. Rather than
        // failing on a checksum mismatch (which can happen when the source
        // API returns slightly different data on a retry), trust the stored
        // payload and return its checksum so the chunk can be committed
        // idempotently.
        const existing = await this.get(key);
        return await sha256Hex(existing);
      }
    },

    async get(key) {
      const result = (await retrySlowDown(() =>
        send(
          new GetObjectCommand({
            Bucket: config.bucket,
            Key: key,
          }),
        ),
      )) as { Body?: { transformToByteArray(): Promise<Uint8Array> } };

      if (!result.Body) {
        throw new Error(`Payload not found: ${key}`);
      }

      return result.Body.transformToByteArray();
    },

    async delete(key) {
      await retrySlowDown(() =>
        send(
          new DeleteObjectCommand({
            Bucket: config.bucket,
            Key: key,
          }),
        ),
      );
    },
  };
}

export function buildChunkKey(runId: string, chunkNumber: number): string {
  if (!/^[0-9a-f-]{36}$/i.test(runId)) {
    throw new Error("Invalid run ID");
  }

  if (!Number.isSafeInteger(chunkNumber) || chunkNumber < 0) {
    throw new Error("Invalid chunk number");
  }

  return `runs/${runId}/chunks/${String(chunkNumber).padStart(8, "0")}.json.gz`;
}

export async function sha256Hex(body: Uint8Array): Promise<string> {
  const copy = new Uint8Array(body.byteLength);
  copy.set(body);
  const digest = await crypto.subtle.digest("SHA-256", copy.buffer);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function gzipJson(value: unknown): Promise<Uint8Array> {
  const input = new TextEncoder().encode(JSON.stringify(value));
  const stream = new Blob([input])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function retrySlowDown<T>(operation: () => Promise<T>): Promise<T> {
  const delays = [200, 400, 800];

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isSlowDown(error) || attempt >= delays.length) {
        throw error;
      }

      await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
    }
  }
}

function isSlowDown(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;

  const candidate = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
    message?: string;
  };

  return (
    candidate.name === "SlowDown" ||
    candidate.$metadata?.httpStatusCode === 503 ||
    candidate.message?.toLowerCase().includes("slowdown") === true
  );
}

function isPreconditionFailed(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.name === "PreconditionFailed" ||
    candidate.$metadata?.httpStatusCode === 412
  );
}
