import { describe, expect, it, vi } from "vitest";

import { fetchWordPressPostsPage } from "../src/source";

describe("WordPress source adapter", () => {
  it("fetches a bounded posts page with the connector token", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [{ id: 1, title: "First" }],
          pagination: { page: 1, per_page: 50, total: 1, total_pages: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const page = await fetchWordPressPostsPage({
      sourceUrl: "https://example.com",
      sourceToken: "mmwp_source_token",
      pageNumber: 1,
      fetchImpl,
    });

    expect(page).toEqual({
      pageNumber: 1,
      items: [{ id: 1, title: "First" }],
      total: 1,
      totalPages: 1,
    });
    const request = fetchImpl.mock.calls[0][0] as URL;
    expect(request.toString()).toBe(
      "https://example.com/wp-json/migration-master/v1/posts?page=1&per_page=50",
    );
    const init = fetchImpl.mock.calls[0][1] as RequestInit;
    expect(
      (init.headers as Record<string, string>)["X-Migration-Master-Token"],
    ).toBe("mmwp_source_token");
  });

  it("rejects source errors and malformed responses", async () => {
    const failed = vi
      .fn()
      .mockResolvedValue(new Response("denied", { status: 403 }));
    await expect(
      fetchWordPressPostsPage({
        sourceUrl: "https://example.com",
        sourceToken: "mmwp_source_token",
        pageNumber: 1,
        fetchImpl: failed,
      }),
    ).rejects.toThrow("403");

    const malformed = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ items: "invalid" })));
    await expect(
      fetchWordPressPostsPage({
        sourceUrl: "https://example.com",
        sourceToken: "mmwp_source_token",
        pageNumber: 1,
        fetchImpl: malformed,
      }),
    ).rejects.toThrow("invalid");
  });
});
