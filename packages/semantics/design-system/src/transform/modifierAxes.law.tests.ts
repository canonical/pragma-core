import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkModifierAxes } from "./modifierAxes.js";

const DATA_DIR = join(import.meta.dirname, "..", "..", "data");

describe("checkModifierAxes, over the committed graph and resolver", () => {
  it("finds every family's values equal to its resolver modifier's contexts", async () => {
    // A ratchet, not an allowlist: the comparison must equal this list exactly, so a
    // new disagreement fails, and so does fixing the one below without removing it.
    // surface.modal is the experimental modal surface. A modal is an elevation,
    // which is not a modifier, so the context leaves the resolver with the elevation
    // tokens and never gains a Surface value.
    expect(await checkModifierAxes(DATA_DIR)).toEqual([
      { name: "surface", onlyInResolver: ["modal"], onlyInGraph: [] },
    ]);
  });
});
