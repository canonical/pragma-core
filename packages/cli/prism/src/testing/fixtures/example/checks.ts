/**
 * The example distribution's declared check: `check servings`, which reads
 * recipe cards and says whether each states how many it serves. Defined here
 * so prism's tests exercise a declared check end to end — its verb, its tool,
 * its path jail and its verdict — without depending on any real checker.
 */

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type {
  CheckDeclaration,
  Checker,
  CheckerFinding,
} from "../../../kernel/distribution/types.js";

/** The line a card states its servings on. */
const SERVES = /^serves:\s*(\S*)/;

/**
 * Read each card and report it: a failure when no line states its servings,
 * a warning, with its line and column, when it serves nobody.
 */
export const checkServings: Checker = async (paths, { cwd }) => {
  const files: string[] = [];
  const findings: CheckerFinding[] = [];
  for (const file of paths) {
    let text: string;
    try {
      text = await readFile(resolve(cwd, file), "utf8");
    } catch {
      findings.push({
        severity: "failure",
        message: "cannot be read",
        rule: "card.unreadable",
        file,
      });
      continue;
    }
    files.push(file);
    const lines = text.split("\n");
    const at = lines.findIndex((line) => SERVES.test(line));
    if (at === -1) {
      findings.push({
        severity: "failure",
        message: "states no servings",
        rule: "card.servings",
        file,
      });
    } else if (SERVES.exec(lines.at(at) ?? "")?.at(1) === "0") {
      findings.push({
        severity: "warning",
        message: "serves nobody",
        rule: "card.nobody",
        file,
        line: at + 1,
        column: 9,
      });
    }
  }
  return { files, findings };
};

/** The check as the example distribution declares it. */
export const servingsCheck: CheckDeclaration = {
  name: "servings",
  summary: "Check that each recipe card states how many it serves.",
  doc: "Reads each recipe card named and reports a card that states no servings, which fails, and one that serves nobody, which is a warning.",
  useWhen: "after writing or editing a recipe card",
  paths: { name: "card", doc: "A recipe card file" },
  example: { card: ["cards/pancakes.card", "cards/waffles.card"] },
  examples: [{ args: "check servings cards/pancakes.card" }],
  load: async () => checkServings,
};
