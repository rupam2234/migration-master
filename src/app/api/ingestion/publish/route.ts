import {
  appendSnapshotPages,
  createSnapshotRow,
  finalizeSnapshot,
  type SnapshotRow,
} from "@/lib/snapshots";
import { NextRequest, NextResponse } from "next/server";

type PublishPage = { pageNo: number; items: any[] };

export async function POST(req: NextRequest) {
  // Authenticate via shared secret (called by the ingestion worker, not a browser)
  const secret = req.headers.get("x-ingestion-publish-secret")?.trim();
  if (!secret || secret !== process.env.SAAS_PUBLISH_SECRET) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  let body: {
    runId: string;
    userId: string;
    projectId: string;
    direction: string;
    resource: string;
    sourceHost: string | null;
    pages: PublishPage[];
    isFirst?: boolean;
    isFinal?: boolean;
    totalPages?: number;
  };
  try {
    body = (await req.json()) ?? {};
  } catch {
    return NextResponse.json({ message: "Invalid JSON body" }, { status: 400 });
  }

  const {
    runId,
    userId,
    projectId,
    direction,
    resource,
    sourceHost,
    pages,
    isFirst,
    isFinal,
  } = body;

  if (
    !runId ||
    !userId ||
    !projectId ||
    !direction ||
    !resource ||
    !Array.isArray(pages)
  ) {
    return NextResponse.json(
      {
        message:
          "runId, userId, projectId, direction, resource and pages are required",
      },
      { status: 400 },
    );
  }

  try {
    const snapshotPages = pages.map((p) => ({ pageNo: p.pageNo, items: p.items }));

    if (isFirst) {
      // Initialize the snapshot row in FETCHING status
      await createSnapshotRow({
        id: runId,
        userId,
        project: projectId,
        direction,
        resource,
        sourceHost: sourceHost ?? null,
      });
    }

    // Append pages to the snapshot
    await appendSnapshotPages(runId, snapshotPages);

    let status = "FETCHING";
    let finalizedRow: SnapshotRow | null = null;
    if (isFinal) {
      const finalized = await finalizeSnapshot(runId);
      status = finalized.status;
      finalizedRow = finalized;
    }

    return NextResponse.json({
      snapshotId: runId,
      status,
      totalItems: finalizedRow ? finalizedRow.total_items : undefined,
      totalPages: finalizedRow ? finalizedRow.total_pages : undefined,
    });
  } catch (cause) {
    return NextResponse.json(
      {
        message:
          cause instanceof Error ? cause.message : "Failed to publish ingestion snapshot",
      },
      { status: 500 },
    );
  }
}