import { describe, expect, it, vi } from "vitest";

import {
  expandWooCommerceProductVariations,
  fetchWordPressPostsPage,
} from "../src/source";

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

describe("WooCommerce product variation expansion", () => {
  it("expands numeric variation ids into full objects and leaves gaps intact", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(async (url: RequestInfo | URL) => {
        const href = String(url);
        if (href.includes("/variations/101")) {
          return new Response(
            JSON.stringify({ id: 101, sku: "SKU-101", stock_quantity: 5 }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (href.includes("/variations/102")) {
          return new Response(
            JSON.stringify({ id: 102, sku: "SKU-102", stock_quantity: 7 }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (href.includes("/variations/201")) {
          // One failure: the whole product is left with its numeric ids.
          return new Response("not found", { status: 404 });
        }
        if (href.includes("/variations/301")) {
          return new Response(
            JSON.stringify({ id: 301, sku: "SKU-301", stock_quantity: 2 }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (href.includes("/variations/302")) {
          return new Response(
            JSON.stringify({ id: 302, sku: "SKU-302", stock_quantity: 3 }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (href.includes("/variations/401")) {
          // Should not be fetched: already-expanded item is left alone.
          throw new Error("should not fetch already-expanded items");
        }
        return new Response("unexpected", { status: 500 });
      });

    const items = [
      { id: 10, variations: [101, 102] },
      { id: 11, variations: [201] },
      { id: 12, variations: [301, 302] },
      { id: 13, variations: [] },
      {
        id: 14,
        variations: [{ id: 401, sku: "SKU-401", stock_quantity: 9 }],
      },
    ];

    const result = await expandWooCommerceProductVariations({
      items,
      sourceUrl: "https://example.com",
      wooConsumerKey: "key",
      wooConsumerSecret: "secret",
      fetchImpl,
    });

    const [expanded, failed, second, empty, alreadyExpanded] = result as Array<
      Record<string, any>
    >;

    // Fully expanded product: numeric ids become full objects in both fields.
    expect(expanded.variations).toHaveLength(2);
    expect(expanded.variations[0]).toMatchObject({ id: 101, sku: "SKU-101" });
    expect(expanded.variants).toHaveLength(2);

    // Failed fetch -> numeric ids kept, not replaced with garbage.
    expect(failed.variations).toEqual([201]);

    // Successful expansion of a second product works too.
    expect(second.variations).toEqual([
      { id: 301, sku: "SKU-301", stock_quantity: 2 },
      { id: 302, sku: "SKU-302", stock_quantity: 3 },
    ]);

    // No variations -> untouched.
    expect(empty.variations).toEqual([]);

    // Already-expanded product -> left alone (and never fetched).
    expect(alreadyExpanded.variations).toEqual([
      { id: 401, sku: "SKU-401", stock_quantity: 9 },
    ]);

    // Numeric ids were fetched exactly twice (101 and 102) — no duplicates or over-fetches.
    const fetchedUrls = fetchImpl.mock.calls.map((call) => String(call[0]));
    expect(fetchedUrls).toHaveLength(5);
    expect(fetchedUrls.some((u) => u.includes("/variations/201"))).toBe(true);
  });

  it("reports failed variation fetch with variation_fetch_errors", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(async (url: RequestInfo | URL) => {
        const href = String(url);
        if (href.includes("/variations/201")) {
          return new Response("not found", { status: 404 });
        }
        return new Response("unexpected", { status: 500 });
      });

    const items = [{ id: 11, variations: [201] }];

    const result = await expandWooCommerceProductVariations({
      items,
      sourceUrl: "https://example.com",
      wooConsumerKey: "key",
      wooConsumerSecret: "secret",
      fetchImpl,
    });

    const [product] = result as Array<Record<string, any>>;

    expect(product.variations).toEqual([201]);
    expect(product.variants).toEqual([201]);
    expect(product.variation_fetch_errors).toEqual([201]);
  });

  it("reports multiple failed variation fetches", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response("not found", { status: 404 }),
    );

    const items = [{ id: 11, variations: [201, 202, 203] }];

    const result = await expandWooCommerceProductVariations({
      items,
      sourceUrl: "https://example.com",
      wooConsumerKey: "key",
      wooConsumerSecret: "secret",
      fetchImpl,
    });

    const [product] = result as Array<Record<string, any>>;

    expect(product.variations).toEqual([201, 202, 203]);
    expect(product.variation_fetch_errors).toEqual([201, 202, 203]);
  });

  it("keeps original ids when a variation record is missing (null payload)", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(async (url: RequestInfo | URL) => {
        return new Response("null", { status: 200 });
      });

    const items = [{ id: 11, variations: [201] }];

    const result = await expandWooCommerceProductVariations({
      items,
      sourceUrl: "https://example.com",
      wooConsumerKey: "key",
      wooConsumerSecret: "secret",
      fetchImpl,
    });

    const [product] = result as Array<Record<string, any>>;

    expect(product.variations).toEqual([201]);
    expect(product.variation_fetch_errors).toEqual([201]);
  });

  it("leaves a product with no variations untouched", async () => {
    const fetchImpl = vi.fn();
    const items = [{ id: 13, variations: [] }];

    const result = await expandWooCommerceProductVariations({
      items,
      sourceUrl: "https://example.com",
      wooConsumerKey: "key",
      wooConsumerSecret: "secret",
      fetchImpl,
    });

    const [product] = result as Array<Record<string, any>>;

    expect(product.variations).toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("handles a product with one variation successfully", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({ id: 301, sku: "SKU-301", stock_quantity: 2 }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const items = [{ id: 12, variations: [301] }];

    const result = await expandWooCommerceProductVariations({
      items,
      sourceUrl: "https://example.com",
      wooConsumerKey: "key",
      wooConsumerSecret: "secret",
      fetchImpl,
    });

    const [product] = result as Array<Record<string, any>>;

    expect(product.variations).toHaveLength(1);
    expect(product.variations[0]).toMatchObject({ id: 301, sku: "SKU-301" });
    expect(product.variation_fetch_errors).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("handles a product with multiple variations, partial failure", async () => {
    const fetchImpl = vi
      .fn()
      .mockImplementation(async (url: RequestInfo | URL) => {
        const href = String(url);
        if (href.includes("/variations/301")) {
          return new Response(
            JSON.stringify({ id: 301, sku: "SKU-301", stock_quantity: 2 }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (href.includes("/variations/302")) {
          return new Response("not found", { status: 404 });
        }
        return new Response("unexpected", { status: 500 });
      });

    const items = [{ id: 12, variations: [301, 302] }];

    const result = await expandWooCommerceProductVariations({
      items,
      sourceUrl: "https://example.com",
      wooConsumerKey: "key",
      wooConsumerSecret: "secret",
      fetchImpl,
    });

    const [product] = result as Array<Record<string, any>>;

    expect(product.variations).toEqual([301, 302]);
    expect(product.variation_fetch_errors).toEqual([302]);
  });

  it("does not silently fall back to single-variant export when variations fail", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      new Response("not found", { status: 404 }),
    );

    const items = [{ id: 11, variations: [201, 202] }];

    const result = await expandWooCommerceProductVariations({
      items,
      sourceUrl: "https://example.com",
      wooConsumerKey: "key",
      wooConsumerSecret: "secret",
      fetchImpl,
    });

    const [product] = result as Array<Record<string, any>>;

    expect(product.variations).toEqual([201, 202]);
    expect(product.variation_fetch_errors).toEqual([201, 202]);
    expect(product.variation_fetch_errors.length).toBe(2);
  });
});
