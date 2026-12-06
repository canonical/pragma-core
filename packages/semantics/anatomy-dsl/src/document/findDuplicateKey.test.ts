import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";
import { DUPLICATE_KEY, MINIMAL, manyKeys } from "../../testing/fixtures.js";
import findDuplicateKey from "./findDuplicateKey.js";

/** Parse text with the package's own key check off. */
const parse = (text: string) => parseDocument(text, { uniqueKeys: false });

describe("findDuplicateKey", () => {
  it("finds nothing when every mapping's keys differ", () => {
    expect(findDuplicateKey(parse(MINIMAL))).toBeUndefined();
    expect(findDuplicateKey(parse("a: {x: 1}\nb: {x: 1}\n"))).toBeUndefined();
  });

  it("finds the second of two equal keys", () => {
    expect(findDuplicateKey(parse(DUPLICATE_KEY))).toBe(
      DUPLICATE_KEY.indexOf("  uri: global.component.link") + 2,
    );
  });

  it("takes linear time over tens of thousands of keys", () => {
    const document = parse(manyKeys(95_559));
    const started = performance.now();
    expect(findDuplicateKey(document)).toBeUndefined();
    expect(performance.now() - started).toBeLessThan(2_000);
  });
});
