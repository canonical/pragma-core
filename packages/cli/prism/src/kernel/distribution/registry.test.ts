/**
 * The registry holds one distribution for the life of the program: installing
 * another after the first was read would leave modules that read it at load
 * on the old one.
 */

import { describe, expect, it, vi } from "vitest";
import { testDistribution } from "../../testing/distribution.js";
import type { Distribution } from "./types.js";

/** A fresh registry, as a shipped process starts with. */
const freshRegistry = async () => {
  vi.resetModules();
  return import("./registry.js");
};

const other: Distribution = {
  ...testDistribution,
  config: { ...testDistribution.config, name: "orchard" },
};

describe("installDistribution (PROTECTED)", () => {
  it("replaces an installed distribution nothing has read yet", async () => {
    const registry = await freshRegistry();
    registry.installDistribution(testDistribution);
    registry.installDistribution(other);
    expect(registry.installedDistribution().config.name).toBe("orchard");
  });

  it("throws once the installed distribution was read", async () => {
    const registry = await freshRegistry();
    registry.installDistribution(testDistribution);
    registry.installedDistribution();
    expect(() => registry.installDistribution(other)).toThrow(
      /"recipes" was already read; "orchard" cannot replace it/,
    );
    // Installing the same one again changes nothing, so it is allowed.
    expect(() => registry.installDistribution(testDistribution)).not.toThrow();
  });

  it("throws on a read before any install", async () => {
    const registry = await freshRegistry();
    expect(() => registry.installedDistribution()).toThrow(
      /No distribution is installed/,
    );
  });
});
