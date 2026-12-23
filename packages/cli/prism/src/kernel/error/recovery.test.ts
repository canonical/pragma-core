import { describe, expect, it } from "vitest";
import { RECOVERY_CLI_PREFIX } from "../../constants.js";
import { callRecovery } from "./recovery.js";

describe("recovery.cli invariant (D5)", () => {
  it("carries the shipped distribution's recovery prefix", () => {
    // The prefix is DERIVED from the installed distribution's `name`, so
    // recovery hints quote a command the installed binary actually answers to.
    // This pins the value the test distribution declares; `src/identity.test.ts`
    // proves the derivation by varying the config.
    expect(RECOVERY_CLI_PREFIX).toBe("recipes ");
  });

  it("derives both spellings from the one call it is given", () => {
    // The caller names a CALL, so a hint naming the wrong binary — or a CLI
    // string and an MCP hint that disagree about an argument — is unwritable
    // rather than merely asserted against. `kernel/copy.test.ts`'s position
    // rule still sees the raw `cli:` literals that never reach this function.
    expect(
      callRecovery(
        { verb: "config unset", params: { key: "tier" } },
        "Clear the field.",
      ),
    ).toEqual({
      cli: "recipes config unset tier",
      message: "Clear the field.",
      // A mutating tool is plan-first: the recovery never carries `confirm`.
      mcp: { tool: "config_unset", params: { key: "tier" } },
    });
  });

  it("spells a flag, quotes what a shell would split, and repeats a variadic positional", () => {
    expect(
      callRecovery(
        {
          verb: "graph connect",
          params: { a: "owl:Class", b: "rdfs:Class", hops: 3 },
        },
        "m",
      ).cli,
    ).toBe("recipes graph connect --hops 3 owl:Class rdfs:Class");
    expect(
      callRecovery(
        { verb: "graph query", params: { sparql: "ASK { ?s ?p 'x' }" } },
        "m",
      ).cli,
    ).toBe("recipes graph query 'ASK { ?s ?p '\\''x'\\'' }'");
    expect(
      callRecovery(
        { verb: "recipe lookup", params: { name: ["Pancakes", "Gazpacho"] } },
        "m",
      ).cli,
    ).toBe("recipes recipe lookup Pancakes Gazpacho");
    expect(
      callRecovery(
        { verb: "sources update", params: { skipInvalid: true } },
        "m",
      ).cli,
    ).toBe("recipes sources update --skip-invalid");
    expect(
      callRecovery(
        { verb: "sources update", params: { skipInvalid: false } },
        "m",
      ).cli,
    ).toBe("recipes sources update");
  });

  it("names no MCP tool for a verb withheld from MCP", () => {
    expect(callRecovery({ verb: "version" }, "See the version.")).toEqual({
      cli: "recipes version",
      message: "See the version.",
    });
  });
});
