/**
 * A project noun never replaces one of pragma's own: with a project story
 * named `block`, `pragma block lookup` still reads the design system, and the
 * command says the project noun was skipped.
 */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runCli } from "@canonical/prism-cli/testing";
import { describe, expect, it } from "vitest";

const SHIPPED_ENTRY = fileURLToPath(
  new URL("../../dist/src/index.js", import.meta.url),
);

describe("a project noun named like pragma's own (PROTECTED)", () => {
  it("is skipped with a warning; pragma's block lookup keeps working", () => {
    const cwd = mkdtempSync(join(tmpdir(), "pragma-collision-"));
    writeFileSync(join(cwd, ".git"), "");
    writeFileSync(
      join(cwd, "pragma.config.ts"),
      `export default ${JSON.stringify({
        stories: [
          {
            noun: "block",
            description: "My blocks.",
            list: {
              query: "SELECT ?uri WHERE { ?uri a <x:Mine> }",
              columns: [{ field: "uri" }],
            },
          },
        ],
      })};\n`,
    );
    const result = runCli(["block", "lookup", "Button"], {
      cwd,
      entry: SHIPPED_ENTRY,
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toContain("Button");
    expect(result.stderr).toContain(
      `the project noun "block" is skipped: it would replace pragma's own noun "block".`,
    );
  });
});
