import { describe, expect, it } from "vitest";
import decidePromotion, { type PromotionFacts } from "./decidePromotion.js";

const PROMOTES: PromotionFacts = {
  validatedStore: true,
  requirement: "plain",
  onEmbeddedType: false,
  unpinned: undefined,
};

describe("decidePromotion", () => {
  // One row per clause: every other fact holds, so only that clause decides.
  it.each<[string, Partial<PromotionFacts>, boolean, string | undefined]>([
    ["every clause holds", {}, true, undefined],
    [
      "the store does not enforce",
      { validatedStore: false },
      false,
      "does not enforce its shapes",
    ],
    [
      "no shape requires a value",
      { requirement: "none" },
      false,
      "no shape at sh:Violation",
    ],
    [
      "only sh:or branches require it",
      { requirement: "branch" },
      false,
      "only sh:or branches",
    ],
    [
      "a default stands in for it",
      { requirement: "defaulted" },
      false,
      "sh:defaultValue or sh:values",
    ],
    [
      "the type takes untyped embedded values",
      { onEmbeddedType: true },
      false,
      "embedded value",
    ],
    [
      "the kind is not pinned",
      { unpinned: "add sh:datatype" },
      false,
      "add sh:datatype",
    ],
  ])("%s → non-null %s", (_, facts, nonNull, reason) => {
    const verdict = decidePromotion({ ...PROMOTES, ...facts });
    expect(verdict.nonNull).toBe(nonNull);
    if (reason !== undefined) {
      expect(verdict).toMatchObject({
        reason: expect.stringContaining(reason),
      });
    }
  });

  it("names the first clause that fails, in rule order", () => {
    expect(
      decidePromotion({
        validatedStore: true,
        requirement: "defaulted",
        onEmbeddedType: true,
        unpinned: "add sh:datatype",
      }),
    ).toMatchObject({ reason: expect.stringContaining("sh:defaultValue") });
  });
});
