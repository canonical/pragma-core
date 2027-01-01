import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packageDir = dirname(dirname(fileURLToPath(import.meta.url)));

// The example is a file so that the compiler checks it; the README shows it
// so that a reader finds it. This holds the two equal.
describe("the fetch function for Relay that the README shows", () => {
  it("is the text of the example file that the package type-checks", () => {
    const readme = readFileSync(join(packageDir, "README.md"), "utf8");
    const example = readFileSync(
      join(packageDir, "examples", "relay", "createFetch.ts"),
      "utf8",
    );

    expect(example).toContain("export default function createFetch(");
    expect(readme).toContain(`\`\`\`typescript\n${example}\`\`\`\n`);
  });
});
