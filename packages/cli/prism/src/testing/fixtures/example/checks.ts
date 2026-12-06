/**
 * The example distribution's declared check: `check servings`, which reads
 * recipe cards and says whether each states how many it serves. Defined here
 * so prism's tests exercise a declared check end to end — its verb, its tool,
 * its path handling, its bounds and its verdict — without depending on any
 * real checker.
 */

import type {
  CheckDeclaration,
  Checker,
  CheckerFinding,
} from "../../../kernel/distribution/types.js";

/** The line a card states its servings on. */
const SERVES = /^serves:\s*(\S*)/;

/**
 * Check one card: a failure when no line states its servings, a warning, with
 * its line and column, when it serves nobody.
 */
export const checkServings: Checker = ({ text }) => {
  const lines = text.split("\n");
  const at = lines.findIndex((line) => SERVES.test(line));
  if (at === -1) {
    return [
      {
        severity: "failure",
        message: "states no servings",
        rule: "card.servings",
      },
    ];
  }
  const findings: CheckerFinding[] =
    SERVES.exec(lines.at(at) ?? "")?.at(1) === "0"
      ? [
          {
            severity: "warning",
            message: "serves nobody",
            rule: "card.nobody",
            line: at + 1,
            column: 9,
          },
        ]
      : [];
  return findings;
};

/** The check as the example distribution declares it. */
export const servingsCheck: CheckDeclaration = {
  name: "servings",
  summary: "Check that each recipe card states how many it serves.",
  doc: "Reports a card that states no servings, which fails, and one that serves nobody, which is a warning. A folder stands for every .card file beneath it.",
  useWhen: "after writing or editing a recipe card",
  paths: {
    name: "card",
    doc: "A recipe card, or a folder of them",
    endings: [".card"],
  },
  example: { card: ["cards/pancakes.card", "cards/waffles.card"] },
  examples: [{ args: "check servings cards", note: "every card in a folder" }],
  load: async () => checkServings,
};
