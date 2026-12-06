import { describe, expect, it } from "vitest";
import readCheckerFindings from "./readCheckerFindings.js";

describe("readCheckerFindings", () => {
  it("keeps the fields check knows, naming the file", () => {
    expect(
      readCheckerFindings(
        [
          {
            severity: "warning",
            message: "m",
            rule: "r",
            line: 2,
            column: 3,
            text: "the whole file",
          },
        ],
        "a.card",
      ),
    ).toEqual([
      {
        severity: "warning",
        message: "m",
        rule: "r",
        file: "a.card",
        line: 2,
        column: 3,
      },
    ]);
  });

  it("drops a column without a line, and positions that are not whole numbers from 1", () => {
    expect(
      readCheckerFindings(
        [
          { severity: "failure", message: "a", column: 4 },
          { severity: "failure", message: "b", line: 0, column: 1 },
          { severity: "failure", message: "c", line: 3, column: 1.5 },
        ],
        "f",
      ),
    ).toEqual([
      { severity: "failure", message: "a", file: "f" },
      { severity: "failure", message: "b", file: "f" },
      { severity: "failure", message: "c", file: "f", line: 3 },
    ]);
  });

  it("fails on an entry without a known severity or a message", () => {
    expect(
      readCheckerFindings(
        [
          { message: "m" },
          { severity: "info", message: "m" },
          null,
          { severity: "failure" },
        ],
        "f",
      ).map((finding) => [finding.severity, finding.rule, finding.message]),
    ).toEqual([
      [
        "failure",
        "check.malformed",
        "the checker returned a finding without a known severity",
      ],
      [
        "failure",
        "check.malformed",
        "the checker returned a finding without a known severity",
      ],
      [
        "failure",
        "check.malformed",
        "the checker returned a finding without a known severity",
      ],
      [
        "failure",
        "check.malformed",
        "the checker returned a finding without a message",
      ],
    ]);
  });

  it("fails on a result that is not a list", () => {
    expect(readCheckerFindings(undefined, "f")).toEqual([
      {
        severity: "failure",
        message: "the checker returned no list of findings",
        rule: "check.malformed",
        file: "f",
      },
    ]);
  });
});
