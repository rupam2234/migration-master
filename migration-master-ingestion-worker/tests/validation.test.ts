import { describe, expect, it } from "vitest";

import { parseRunRequest } from "../src/validation";

const valid = {
  runId: "1b0f89a7-1f92-4f24-9c05-77bbcbce36d1",
  userId: "8b3c1c9e-3f4b-4c7b-9f2a-0b2f6a9d1e11",
  projectId: "project_123",
  direction: "wp_to_shopify",
  resource: "posts",
  sourceHost: "example.com",
  sourceUrl: "https://example.com",
  sourceToken: "mmwp_test_token_1234567890",
  totalPages: 100,
};

describe("parseRunRequest", () => {
  it("accepts a valid bounded run", () => {
    expect(parseRunRequest(valid, 10_000)).toEqual({ ok: true, value: valid });
  });

  it("rejects excessive page counts", () => {
    const result = parseRunRequest({ ...valid, totalPages: 10_001 }, 10_000);
    expect(result).toMatchObject({ ok: false });
  });

  it("rejects unknown directions", () => {
    const result = parseRunRequest({ ...valid, direction: "other" }, 10_000);
    expect(result).toMatchObject({ ok: false });
  });

  it("rejects invalid source hosts", () => {
    const result = parseRunRequest(
      { ...valid, sourceHost: "https://example.com/path" },
      10_000,
    );
    expect(result).toMatchObject({ ok: false });
  });

  it("rejects non-HTTPS and mismatched source URLs", () => {
    expect(
      parseRunRequest({ ...valid, sourceUrl: "http://example.com" }, 10_000),
    ).toMatchObject({ ok: false });
    expect(
      parseRunRequest(
        { ...valid, sourceUrl: "https://other.example.com" },
        10_000,
      ),
    ).toMatchObject({ ok: false });
  });

  it("rejects local source hosts", () => {
    expect(
      parseRunRequest(
        {
          ...valid,
          sourceHost: "127.0.0.1",
          sourceUrl: "https://127.0.0.1",
        },
        10_000,
      ),
    ).toMatchObject({ ok: false });
  });

  it("rejects unsupported ingestion slices", () => {
    expect(
      parseRunRequest({ ...valid, resource: "pages" }, 10_000),
    ).toMatchObject({ ok: false });
  });
});
