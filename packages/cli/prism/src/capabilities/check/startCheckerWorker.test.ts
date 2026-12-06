import { describe, expect, it } from "vitest";
import { CHECK_BOUNDS } from "./constants.js";
import startCheckerWorker from "./startCheckerWorker.js";

/** The example checkers' module. */
const CHECKERS = new URL(
  "../../testing/fixtures/example/checks.ts",
  import.meta.url,
).href;

describe("startCheckerWorker", () => {
  it("loads a checker and answers each file's text", async () => {
    const worker = startCheckerWorker(CHECKERS, "checkServings", CHECK_BOUNDS);
    try {
      expect(await worker.ready()).toBe(true);
      expect(await worker.check({ file: "a.card", text: "bread" })).toEqual({
        kind: "answer",
        id: 0,
        findings: [
          {
            severity: "failure",
            message: "states no servings",
            rule: "card.servings",
          },
        ],
        more: 0,
      });
    } finally {
      await worker.stop();
    }
  });

  it("says when the export is not a checker", async () => {
    const worker = startCheckerWorker(CHECKERS, "nothingHere", CHECK_BOUNDS);
    expect(await worker.ready()).toBe(false);
    await worker.stop();
  });

  it("answers every later file with the end once it has stopped", async () => {
    const worker = startCheckerWorker(CHECKERS, "checkServings", CHECK_BOUNDS);
    await worker.ready();
    await worker.stop();
    expect(await worker.check({ file: "a.card", text: "" })).toEqual({
      kind: "stopped",
    });
  });
});
