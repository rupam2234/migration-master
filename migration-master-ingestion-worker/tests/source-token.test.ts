import { describe, expect, it } from "vitest";

import { decryptSourceToken, encryptSourceToken } from "../src/source-token";

describe("source token encryption", () => {
  it("round-trips a token without storing it in plaintext", async () => {
    const token = "mmwp_secret_source_token";
    const encrypted = await encryptSourceToken(token, "workflow-secret");

    expect(encrypted).not.toContain(token);
    expect(await decryptSourceToken(encrypted, "workflow-secret")).toBe(token);
  });

  it("rejects a token encrypted with a different secret", async () => {
    const encrypted = await encryptSourceToken(
      "mmwp_secret_source_token",
      "workflow-secret",
    );

    await expect(
      decryptSourceToken(encrypted, "different-secret"),
    ).rejects.toThrow();
  });
});
