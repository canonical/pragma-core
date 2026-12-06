/**
 * The example distribution's declared check, `check servings`, and the
 * checkers its tests run: the real one, which reads recipe cards and says
 * whether each states how many it serves, and hostile ones, which spin, grow
 * their heap, throw, or return far too many findings. Declared by module and
 * export like any checker, this file is loaded in a worker thread by itself,
 * so it imports types only.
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

/** A checker that never returns, and never yields. */
export const spinForever: Checker = () => {
  for (;;) {
    // Spins until its worker is terminated.
  }
};

/** A checker that grows its heap until its worker is stopped. */
export const allocateForever: Checker = () => {
  const hoard: unknown[] = [];
  for (;;) hoard.push(new Array(100_000).fill({ hoard }));
};

/** A checker that throws a message no answer may repeat. */
export const throwSecret: Checker = () => {
  throw new Error("secret: hunter2");
};

/** A checker that returns a million findings with long messages. */
export const reportMillions: Checker = () => {
  const message = "x".repeat(5_000);
  return Array.from({ length: 1_000_000 }, () => ({
    severity: "failure" as const,
    message,
  }));
};

/** A checker that ends its own worker. */
export const exitWorker: Checker = () => process.exit(0);

/** A checker that returns what is not a list. */
export const returnNothing: Checker = () => undefined as never;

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
  checker: {
    module: "./fixtures/example/checks.ts",
    export: "checkServings",
  },
};
