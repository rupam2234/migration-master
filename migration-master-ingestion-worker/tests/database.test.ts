import { beforeEach, describe, expect, it, vi } from "vitest";

const { query, neon } = vi.hoisted(() => ({
  query: vi.fn(),
  neon: vi.fn(() => query),
}));

vi.mock("@neondatabase/serverless", () => ({ neon }));

import { commitIngestionChunk } from "../src/database";

describe("ingestion database commits", () => {
  beforeEach(() => {
    query.mockReset();
    query.mockResolvedValue([
      { next_chunk: 1, total_pages: 5, total_items: 50 },
    ]);
  });

  it("parameterizes atomic chunk commits", async () => {
    const runId = "1b87020a-9212-4ccc-a41a-dee4ea05b236";
    const payloadKey = `runs/${runId}/chunks/00000000.json.gz`;
    const checksum = "a".repeat(64);

    await commitIngestionChunk({
      databaseUrl: "postgresql://example.invalid/database",
      runId,
      chunkNumber: 0,
      payloadKey,
      payloadChecksum: checksum,
      pages: [{ pageNumber: 1, itemCount: 50 }],
    });

    expect(neon).toHaveBeenCalledWith("postgresql://example.invalid/database");
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, ...values] = query.mock.calls[0] as [
      TemplateStringsArray,
      ...unknown[],
    ];
    const text = sql.join("?");
    expect(text).toContain("WITH advanced AS");
    expect(text).toContain("INSERT INTO ingestion_page_commits");
    expect(text).not.toContain(runId);
    expect(text).not.toContain(payloadKey);
    expect(text).not.toContain(checksum);
    expect(values).toEqual(
      expect.arrayContaining([
        runId,
        payloadKey,
        checksum,
        JSON.stringify([{ page_number: 1, item_count: 50 }]),
      ]),
    );
  });
});
