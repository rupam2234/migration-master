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
import {
  fetchWooCommerceChunk,
  fetchWordPressPostsChunk,
  expandWooCommerceProductVariations,
} from "./source";

const WOOCOMMERCE_RESOURCES = new Set([
  "products",
  "customers",
  "coupons",
  "orders",
]);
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
          const isWooCommerce = WOOCOMMERCE_RESOURCES.has(
            event.payload.resource,
          );
          const firstPage = chunkNumber * CHUNK_SIZE + 1;
          const pageCount = Math.min(
            CHUNK_SIZE,
            event.payload.totalPages - chunkNumber * CHUNK_SIZE,
          );

          let pages: Array<{ pageNumber: number; items: unknown[] }>;
          if (isWooCommerce) {
            const wooKey = event.payload.wooConsumerKey;
            const wooSecret = event.payload.wooConsumerSecret;
            if (!wooKey || !wooSecret) {
              throw new Error(
                `WooCommerce credentials missing for resource ${event.payload.resource}`,
              );
            }
            pages = await fetchWooCommerceChunk({
              sourceUrl: event.payload.sourceUrl,
              wooConsumerKey: wooKey,
              wooConsumerSecret: wooSecret,
              resource: event.payload.resource,
              firstPage,
              pageCount,
            });
            // Products arrive with numeric variation ids only; expand them so
            // downstream pipelines see full variation objects (SKU, stock,
            // price, attributes) instead of 0 stock.
            if (event.payload.resource === "products") {
              pages = await Promise.all(
                pages.map(async (page) => ({
                  ...page,
                  items: await expandWooCommerceProductVariations({
                    items: page.items,
                    sourceUrl: event.payload.sourceUrl,
                    wooConsumerKey: wooKey,
                    wooConsumerSecret: wooSecret,
                  }),
                })),
              );
            }
          } else {
            const encryptedToken = event.payload.encryptedSourceToken;
            if (!encryptedToken) {
              throw new Error(
                `WordPress source token missing for resource ${event.payload.resource}`,
              );
            }
            const sourceToken = await decryptSourceToken(
              encryptedToken,
              this.env.INGESTION_AUTH_SECRET,
            );
            pages = await fetchWordPressPostsChunk({
              sourceUrl: event.payload.sourceUrl,
              sourceToken,
              firstPage,
              pageCount,
            });
          }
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

          // Publish this chunk to the SaaS export pipeline
          const isFirst = chunkNumber === 0;
          const isFinal = commit.nextChunk >= totalChunks;
          const publishResponse = await fetch(
            `${this.env.SAAS_URL}/api/ingestion/publish`,
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-Ingestion-Publish-Secret": this.env.SAAS_PUBLISH_SECRET,
              },
              body: JSON.stringify({
                runId: event.payload.runId,
                userId: event.payload.userId,
                projectId: event.payload.projectId,
                direction: event.payload.direction,
                resource: event.payload.resource,
                sourceHost: event.payload.sourceHost,
                pages: pages.map((page) => ({
                  pageNo: page.pageNumber,
                  items: page.items,
                })),
                isFirst,
                isFinal,
                totalPages: event.payload.totalPages,
              }),
              signal: AbortSignal.timeout(60_000),
            },
          );
          if (!publishResponse.ok) {
            const body = await publishResponse.text().catch(() => "");
            throw new Error(
              `SaaS publish failed: HTTP ${publishResponse.status}${body ? ` — ${body}` : ""}`,
            );
          }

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
