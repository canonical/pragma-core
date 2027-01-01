import { afterEach, describe, expect, it, vi } from "vitest";
import { contentHash } from "./hash.js";

const SOURCES = [{ path: "a.ttl", content: "ex:one a ex:X ." }];

/** `contentHash` as a CLI has it whose engine reads the format before. */
const loadOlderContentHash = async (): Promise<typeof contentHash> => {
  vi.resetModules();
  vi.doMock("@canonical/ke-graphql", async (importActual) => {
    const actual = await importActual<typeof import("@canonical/ke-graphql")>();
    return { ...actual, ARTIFACT_VERSION: actual.ARTIFACT_VERSION - 1 };
  });
  return (await import("./hash.js")).contentHash;
};

afterEach(() => {
  vi.doUnmock("@canonical/ke-graphql");
  vi.resetModules();
});

describe("contentHash", () => {
  // A build reuses a complete directory of the same hash. Were the format not
  // hashed, the update that a refused pack recommends would reuse that pack.
  it("gives the same sources another hash under another extraction format", async () => {
    const older = await loadOlderContentHash();

    expect(await older(SOURCES)).not.toBe(await contentHash(SOURCES));
  });
});
