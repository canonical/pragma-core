import { describe, expect, it } from "vitest";
import {
  deepFlow,
  MINIMAL,
  manyKeys,
  NESTED_SECRET,
  NO_NODE,
  PRIMITIVE_NOT_LAST,
  PRIMITIVE_NOT_LAST_MESSAGE,
} from "../../testing/fixtures.js";
import { RULES } from "../value.js";
import check from "./check.js";

describe("check", () => {
  it("finds nothing in an anatomy that parses", () => {
    expect(check({ file: "a.yaml", text: MINIMAL })).toEqual([]);
  });

  it("reports a rejected value with its rule, line and column", () => {
    expect(check({ text: PRIMITIVE_NOT_LAST })).toEqual([
      {
        severity: "failure",
        message: PRIMITIVE_NOT_LAST_MESSAGE,
        rule: "value.primitiveNotLast",
        line: 4,
        column: 23,
      },
    ]);
  });

  it("reports a problem without a location as rule and message", () => {
    expect(check({ text: NO_NODE })).toEqual([
      {
        severity: "failure",
        message: "An anatomy document is a mapping with one `node` key",
        rule: "anatomy.document",
      },
    ]);
  });

  it("checks an anatomy with 95,559 distinct keys in seconds", () => {
    const started = performance.now();
    expect(check({ text: manyKeys(95_559) })).toEqual([]);
    expect(performance.now() - started).toBeLessThan(10_000);
  });

  it("refuses text nested 500,000 deep at once", () => {
    const [finding] = check({ text: deepFlow(500_000) });
    expect(finding?.rule).toBe("yaml.syntax");
  });

  it("never quotes a nested mapping it rejects", () => {
    const [finding] = check({ text: NESTED_SECRET });
    expect(finding?.message).toBe(
      `style value of gap "{…}" is rejected: ${RULES.nested}`,
    );
    expect(finding?.message).not.toContain("hunter2");
  });
});
