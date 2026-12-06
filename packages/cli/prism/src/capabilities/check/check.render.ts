/**
 * Formatters for `check` and each declared check — plain (tinted on a
 * terminal), llm (Markdown) and json — and the verdict: the data fails when
 * any finding is a failure.
 *
 * Plain lists every failure and at most {@link WARNINGS_SHOWN} warnings per
 * check, with the number left out; json carries them all.
 */

import { BIN_NAME } from "../../constants.js";
import { displaySafe } from "../../kernel/render/displaySafe.js";
import { defaultStyle, type RenderStyle } from "../../kernel/render/style.js";
import {
  CHECK_GLYPHS,
  SUB_BULLET,
  SUB_INDENT,
} from "../../kernel/render/vocabulary.js";
import type { Formatters } from "../../kernel/spec/index.js";
import type { CheckData, CheckFinding, CheckStep } from "./types.js";

/** The most warnings plain and llm list under one check. */
const WARNINGS_SHOWN = 10;

/** Where a finding is: package, file, line and column, or thing and property. */
export function locate(finding: CheckFinding): string {
  const position = [finding.line, finding.column]
    .filter((part) => part !== undefined)
    .map((part) => `:${part}`)
    .join("");
  const file =
    finding.file === undefined ? undefined : `${finding.file}${position}`;
  const parts = [
    finding.package,
    file,
    finding.thing === undefined
      ? undefined
      : finding.property === undefined
        ? finding.thing
        : `${finding.thing} ${finding.property}`,
  ].filter((part) => part !== undefined);
  return parts.join(" ");
}

/** The findings a text rendering lists, and how many warnings it leaves out. */
function shown(step: CheckStep): {
  readonly findings: readonly CheckFinding[];
  readonly hidden: number;
} {
  const failures = step.findings.filter((f) => f.severity === "failure");
  const warnings = step.findings.filter((f) => f.severity === "warning");
  return {
    findings: [...failures, ...warnings.slice(0, WARNINGS_SHOWN)],
    hidden: Math.max(0, warnings.length - WARNINGS_SHOWN),
  };
}

/**
 * A finding as one line of text, the rule it breaks last when it names one.
 * Names, files and messages can come from a package (a shape's `sh:message`,
 * a package name), so control and bidi characters are removed before they
 * reach a terminal.
 */
function findingText(finding: CheckFinding): string {
  const where = locate(finding);
  const prefix = finding.severity === "warning" ? "warning: " : "";
  const rule = finding.rule === undefined ? "" : ` (${finding.rule})`;
  return displaySafe(
    where === ""
      ? `${prefix}${finding.message}${rule}`
      : `${prefix}${where}: ${finding.message}${rule}`,
  );
}

/** Tint a step's glyph by its status. */
function glyph(step: CheckStep, style: RenderStyle): string {
  if (step.status === "pass") return style.green(CHECK_GLYPHS.pass);
  if (step.status === "fail") return style.red(CHECK_GLYPHS.fail);
  return style.yellow(CHECK_GLYPHS.skip);
}

/** The closing tally. */
const tally = (data: CheckData): string =>
  `${data.failures} failure(s), ${data.warnings} warning(s)`;

/**
 * The formatters for one check command, headed by its words after the binary
 * name (`check`, or `check <name>` for a declared check).
 *
 * @param command - The command's words after the binary name.
 * @returns Its plain, llm and json renderings and its verdict.
 */
export function createCheckFormatters(command: string): Formatters<CheckData> {
  const heading = `${command.charAt(0).toUpperCase()}${command.slice(1)}`;
  return {
    plain(data) {
      const style = defaultStyle();
      const width = Math.max(...data.steps.map((step) => step.id.length));
      const lines = [style.bold(`${BIN_NAME} ${command}`), ""];
      for (const step of data.steps) {
        const name = step.id.padEnd(width);
        lines.push(
          `  ${glyph(step, style)}  ${step.status === "fail" ? style.red(name) : style.bold(name)}  ${style.dim(displaySafe(step.summary))}`,
        );
        const { findings, hidden } = shown(step);
        for (const finding of findings) {
          lines.push(
            `${SUB_INDENT}${style.dim(SUB_BULLET)} ${findingText(finding)}`,
          );
        }
        if (hidden > 0) {
          lines.push(
            `${SUB_INDENT}${style.dim(SUB_BULLET)} ${style.dim(`and ${hidden} more warning(s), all listed in the JSON output`)}`,
          );
        }
      }
      lines.push(
        "",
        `  ${data.failures > 0 ? style.red(tally(data)) : style.green(tally(data))}`,
      );
      return lines.join("\n");
    },

    llm(data) {
      const lines = [`## ${heading}`, ""];
      for (const step of data.steps) {
        lines.push(
          `- ${CHECK_GLYPHS[step.status]} **${step.id}**: ${displaySafe(step.summary)}`,
        );
        const { findings, hidden } = shown(step);
        for (const finding of findings)
          lines.push(`  - ${findingText(finding)}`);
        if (hidden > 0) lines.push(`  - and ${hidden} more warning(s)`);
      }
      lines.push("", `_${tally(data)}_`);
      return lines.join("\n");
    },

    json(data) {
      return JSON.stringify(data);
    },

    failed: (data) => !data.passed,
  };
}

/** The formatters for `check` itself. */
export const checkFormatters: Formatters<CheckData> =
  createCheckFormatters("check");
