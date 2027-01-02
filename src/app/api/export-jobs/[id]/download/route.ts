import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/api";
import { getPipelineJob } from "@/lib/export-pipeline";
import { gunzipToString } from "@/lib/compression";

const BOM = "\uFEFF";

const DOWNLOAD_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Download-Options": "noopen",
  "Cache-Control": "no-cache, no-store, must-revalidate",
  Pragma: "no-cache",
  Expires: "0",
};

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  const { user, error } = await requireUser();
  if (error) return error;

  try {
    const job = await getPipelineJob(params.id, user.id);

    if (!job) {
      return NextResponse.json(
        { message: "We couldn’t find that export." },
        { status: 404 },
      );
    }

    if (job.status !== "READY") {
      return NextResponse.json(
        {
          message:
            "Your export files will be available as soon as the migration is complete.",
        },
        { status: 400 },
      );
    }

    const { pool } = await import("@/lib");
    const parts = await pool.query(
      `SELECT part_number, filename, content
       FROM source_snapshot_parts
       WHERE snapshot_id = $1
       ORDER BY part_number`,
      [params.id],
    );

    if (parts.length === 0) {
      return NextResponse.json(
        {
          message:
            "Your export files are still being prepared. Please try again shortly.",
        },
        { status: 404 },
      );
    }

    // Single part → serve raw CSV directly (fastest, no zip overhead)
    if (parts.length === 1) {
      const part = parts[0];
      try {
        const csv = gunzipToString(part.content);
        const csvWithBom = BOM + csv;
        const body = Buffer.from(csvWithBom, "utf8");
        // Single part: drop "-part1" suffix from filename
        const baseFilename = part.filename.replace(/-part\d+(?=\.[a-z]+$)/, "");
      return new NextResponse(body, {
          headers: {
            ...DOWNLOAD_HEADERS,
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="${baseFilename}"`,
            "Content-Length": String(body.byteLength),
          },
        });
      } catch (err) {
        console.error(`gunzip failed for part ${part.part_number}:`, err);
        return NextResponse.json(
          { message: "Export file is corrupted. Please re-export." },
          { status: 500 },
        );
      }
    }

    // Multiple parts → gunzip each, then zip
    const JSZip = (await import("jszip")).default;
    const zip = new JSZip();
    for (const part of parts) {
      try {
        const csv = gunzipToString(part.content);
        zip.file(part.filename, BOM + csv);
      } catch (err) {
        console.error(`[DOWNLOAD] gunzip failed for part ${part.part_number}:`, err);
        return NextResponse.json(
          { message: `Export part ${part.part_number} is corrupted. Please re-export.` },
          { status: 500 }
        );
      }
    }
    const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });

    return new NextResponse(new Uint8Array(zipBuffer), {
      headers: {
        ...DOWNLOAD_HEADERS,
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="export-${params.id}.zip"`,
        "Content-Length": String(zipBuffer.byteLength),
      },
    });
  } catch (error: any) {
    console.error("Failed to download export:", error);
    return NextResponse.json(
      {
        message:
          "We couldn’t prepare your export files. Please try again shortly.",
      },
      { status: 500 },
    );
  }
}
