import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";

import {
  commitIngestionChunk,
  completeIngestionRun,
  initializeIngestionRun,
  readIngestionCheckpoint,
  readIngestionVerification,
} from "./database";
import { fetchWordPressPostsChunk } from "./source";
import { decryptSourceToken } from "./source-token";
import {
  buildChunkKey,
  createPayloadStorageFromEnv,
  gzipJson,
  sha256Hex,
} from "./storage";
import type {
  Env,
  IngestionWorkflowParams,
  IngestionWorkflowResult,
} from "./types";

const CHUNK_SIZE = 10;

export class IngestionWorkflow extends WorkflowEntrypoint<
  Env,
  IngestionWorkflowParams
> {
  async run(
    event: WorkflowEvent<IngestionWorkflowParams>,
    step: WorkflowStep,
  ): Promise<IngestionWorkflowResult> {
    const initialization = await step.do(
      "initialize ingestion run",
      {
        retries: {
          limit: 3,
          delay: "5 seconds",
          backoff: "linear",
        },
      },
      async () => {
        await initializeIngestionRun(this.env.DATABASE_URL, event.payload);
        const checkpoint = await readIngestionCheckpoint(
          this.env.DATABASE_URL,
          event.payload.runId,
        );
        return {
          initializedAt: new Date().toISOString(),
          nextChunk: checkpoint.nextChunk,
        };
      },
    );

    const totalChunks = Math.ceil(event.payload.totalPages / CHUNK_SIZE);
    let nextChunk = initialization.nextChunk;
    const storage = createPayloadStorageFromEnv(this.env);

    while (nextChunk < totalChunks) {
      const chunkNumber = nextChunk;
      const chunk = await step.do(
        `chunk-${String(chunkNumber).padStart(8, "0")}`,
        {
          retries: {
            limit: 5,
            delay: "10 seconds",
            backoff: "exponential",
          },
          timeout: "5 minutes",
        },
        async () => {
          const sourceToken = await decryptSourceToken(
            event.payload.encryptedSourceToken,
            this.env.INGESTION_AUTH_SECRET,
          );
          const firstPage = chunkNumber * CHUNK_SIZE + 1;
          const pageCount = Math.min(
            CHUNK_SIZE,
            event.payload.totalPages - chunkNumber * CHUNK_SIZE,
          );
          const pages = await fetchWordPressPostsChunk({
            sourceUrl: event.payload.sourceUrl,
            sourceToken,
            firstPage,
            pageCount,
          });
          const payload = {
            runId: event.payload.runId,
            resource: event.payload.resource,
            chunkNumber,
            firstPage,
            pages,
          };
          const body = await gzipJson(payload);
          const checksum = await sha256Hex(body);
          const payloadKey = buildChunkKey(event.payload.runId, chunkNumber);
          const storedChecksum = await storage.put({
            key: payloadKey,
            body,
            contentType: "application/gzip",
            checksum,
          });
          const commit = await commitIngestionChunk({
            databaseUrl: this.env.DATABASE_URL,
            runId: event.payload.runId,
            chunkNumber,
            payloadKey,
            payloadChecksum: storedChecksum,
            pages: pages.map((page) => ({
              pageNumber: page.pageNumber,
              itemCount: page.items.length,
            })),
          });
          return { nextChunk: commit.nextChunk, checksum };
        },
      );
      nextChunk = chunk.nextChunk;
    }

    return await step.do(
      "verify and create snapshot",
      {
        retries: {
          limit: 3,
          delay: "5 seconds",
          backoff: "linear",
        },
      },
      async () => {
        const verification = await readIngestionVerification({
          databaseUrl: this.env.DATABASE_URL,
          runId: event.payload.runId,
        });
        if (
          verification.committedPages !== event.payload.totalPages ||
          verification.totalItems < 0
        ) {
          throw new Error("Ingestion verification failed");
        }
        const checksum = await sha256Hex(
          new TextEncoder().encode(verification.checksumSeed),
        );
        return completeIngestionRun({
          databaseUrl: this.env.DATABASE_URL,
          runId: event.payload.runId,
          totalItems: verification.totalItems,
          checksum,
          payloadPrefix: `runs/${event.payload.runId}/chunks`,
        });
      },
    );
  }
}
