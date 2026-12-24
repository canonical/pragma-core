import { afterEach, describe, expect, it, vi } from "vitest";
import digestSha256 from "./digestSha256.js";

describe("digestSha256", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  // The example messages of the Secure Hash Standard (FIPS 180), with the
  // digests it publishes for them.
  it.each([
    ["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"],
    ["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"],
    [
      "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq",
      "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1",
    ],
  ])("gives the published digest of %j", async (text, digest) => {
    expect(await digestSha256(text)).toBe(digest);
  });

  it("reads the text as UTF-8", async () => {
    // The digest `sha256sum` gives the same text, written as UTF-8.
    expect(await digestSha256("Détails €")).toBe(
      "a6ce58683c0b70e2a61482c26f5bfe0e873611cdea23e39f2594019aae9da372",
    );
  });

  it.each([
    ["Web Crypto without crypto.subtle", {}],
    ["no Web Crypto", undefined],
  ])("says what is missing on a platform with %s", async (_what, crypto) => {
    vi.stubGlobal("crypto", crypto);
    await expect(digestSha256("abc")).rejects.toThrow(
      "the platform has no crypto.subtle, which a browser gives only to a secure context (HTTPS or localhost)",
    );
  });
});
