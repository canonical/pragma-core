import { describe, expect, it } from "vitest";
import {
  BIN_NAME,
  DEFAULT_DETAIL_LEVEL,
  DETAIL_LEVELS,
  ISSUES_URL,
  MCP_SERVER_NAME,
  OUTPUT_FORMATS,
  PROGRAM_DESCRIPTION,
  RECOVERY_CLI_PREFIX,
  VERSION,
} from "./constants.js";

describe("constants", () => {
  it("projects the installed distribution's identity", () => {
    // Every value here is read from the installed distribution — the test
    // suite's example (`testing/distribution.ts`). That a different
    // distribution changes the CLI is proven by `src/identity.test.ts`.
    expect(BIN_NAME).toBe("recipes");
    expect(MCP_SERVER_NAME).toBe("recipes");
    expect(PROGRAM_DESCRIPTION).toBe("Explore the recipe graph");
    expect(RECOVERY_CLI_PREFIX).toBe("recipes ");
    expect(ISSUES_URL).toBe("https://example.invalid/recipes/issues");
  });

  it("reads a semver version from the distribution's package", () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });

  it("exposes the stable output formats and detail levels", () => {
    expect(OUTPUT_FORMATS).toEqual(["plain", "llm", "json"]);
    expect(DETAIL_LEVELS).toEqual(["summary", "standard", "detailed"]);
    expect(DETAIL_LEVELS).toContain(DEFAULT_DETAIL_LEVEL);
  });
});
