import { createUpstashNonceStore, verifySignedRequest } from "./auth";
import { requestIngestionCancellation } from "./database";
import { encryptSourceToken } from "./source-token";
import type { Env } from "./types";
import { parseRunRequest } from "./validation";
import { IngestionWorkflow } from "./workflow";

export { IngestionWorkflow };

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const body = request.method === "GET" ? "" : await request.text();

    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "migration-master-ingestion" });
    }

    const auth = await verifySignedRequest({
      request,
      body,
      secret: env.INGESTION_AUTH_SECRET,
      maxAgeSeconds: Number(env.INGESTION_SIGNATURE_MAX_AGE_SECONDS),
      nonceStore: createUpstashNonceStore({
        restUrl: env.UPSTASH_REDIS_REST_URL,
        restToken: env.UPSTASH_REDIS_REST_TOKEN,
      }),
    });

    if (!auth.ok) {
      return json(
        { error: { code: auth.code, message: auth.message } },
        { status: auth.status },
      );
    }

    if (request.method === "POST" && url.pathname === "/runs") {
      return startRun(request, body, env);
    }

    const statusMatch = url.pathname.match(/^\/runs\/([0-9a-f-]+)$/i);
    if (request.method === "GET" && statusMatch) {
      return getRun(statusMatch[1], env);
    }

    const cancelMatch = url.pathname.match(/^\/runs\/([0-9a-f-]+)\/cancel$/i);
    if (request.method === "POST" && cancelMatch) {
      return cancelRun(cancelMatch[1], env);
    }

    return json(
      { error: { code: "NOT_FOUND", message: "Route not found" } },
      { status: 404 },
    );
  },
};

async function startRun(
  request: Request,
  body: string,
  env: Env,
): Promise<Response> {
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(body);
  } catch {
    return json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body is not valid JSON",
        },
      },
      { status: 400 },
    );
  }

  const validation = parseRunRequest(
    parsedBody,
    Number(env.INGESTION_MAX_PAGES_PER_RUN),
  );
  if (!validation.ok) {
    return json(
      { error: { code: "INVALID_REQUEST", message: validation.message } },
      { status: 400 },
    );
  }

  const run = validation.value;
  try {
    const encryptedSourceToken = run.sourceToken
      ? await encryptSourceToken(run.sourceToken, env.INGESTION_AUTH_SECRET)
      : undefined;
    const instance = await env.INGESTION_WORKFLOW.create({
      id: run.runId,
      params: {
        runId: run.runId,
        userId: run.userId,
        projectId: run.projectId,
        direction: run.direction,
        resource: run.resource,
        sourceHost: run.sourceHost,
        sourceUrl: run.sourceUrl,
        encryptedSourceToken,
        wooConsumerKey: run.wooConsumerKey,
        wooConsumerSecret: run.wooConsumerSecret,
        totalPages: run.totalPages,
      },
      retention: {
        successRetention: "1 day",
        errorRetention: "3 days",
      },
    });

    return json(
      {
        runId: run.runId,
        instanceId: instance.id,
        status: "RUNNING",
      },
      { status: 202 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.toLowerCase().includes("already exists")) {
      return json(
        { error: { code: "RUN_EXISTS", message: "Run already exists" } },
        { status: 409 },
      );
    }
    console.error("Failed to start ingestion workflow", error);
    return json(
      {
        error: {
          code: "WORKFLOW_START_FAILED",
          message: "Could not start run",
        },
      },
      { status: 500 },
    );
  }
}

async function getRun(runId: string, env: Env): Promise<Response> {
  try {
    const instance = await env.INGESTION_WORKFLOW.get(runId);
    return json({ runId, status: await instance.status() });
  } catch {
    return json(
      { error: { code: "RUN_NOT_FOUND", message: "Run not found" } },
      { status: 404 },
    );
  }
}

async function cancelRun(runId: string, env: Env): Promise<Response> {
  try {
    const instance = await env.INGESTION_WORKFLOW.get(runId);
    const cancellationRequested = await requestIngestionCancellation(
      env.DATABASE_URL,
      runId,
    );
    await instance.terminate();
    return json({
      runId,
      status: cancellationRequested ? "CANCEL_REQUESTED" : "TERMINATED",
    });
  } catch {
    return json(
      { error: { code: "RUN_NOT_FOUND", message: "Run not found" } },
      { status: 404 },
    );
  }
}

function json(value: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(value), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...init.headers,
    },
  });
}
