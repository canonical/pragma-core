import { describe, expect, it } from "vitest";
import summarizeChecks from "./summarizeChecks.js";

describe("summarizeChecks", () => {
  it("counts failures and warnings across the steps and fails on a failure", () => {
    expect(
      summarizeChecks([
        {
          id: "one",
          status: "fail",
          summary: "",
          findings: [
            { severity: "failure", message: "a" },
            { severity: "warning", message: "b" },
          ],
        },
        {
          id: "two",
          status: "pass",
          summary: "",
          findings: [{ severity: "warning", message: "c" }],
        },
      ]),
    ).toMatchObject({ passed: false, failures: 1, warnings: 2 });
  });

  it("passes when every finding is a warning", () => {
    expect(
      summarizeChecks([
        {
          id: "one",
          status: "pass",
          summary: "",
          findings: [{ severity: "warning", message: "b" }],
        },
      ]),
    ).toMatchObject({ passed: true, failures: 0, warnings: 1 });
  });
});
