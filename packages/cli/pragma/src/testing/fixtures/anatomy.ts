/**
 * Anatomy texts the `check anatomy` tests write into a workspace: one the
 * anatomy language accepts, and one it rejects at a known line and column.
 */

/** Join YAML lines into a document, as a file carries it. */
const joinLines = (lines: readonly string[]): string => `${lines.join("\n")}\n`;

/** An anatomy the language accepts: a named node with a style. */
export const VALID_ANATOMY = joinLines([
  "node:",
  "  uri: global.component.card",
  "  styles:",
  "    layout.gap: spacing.gap",
]);

/** An anatomy whose sequence ends before its primitive, rejected at 4:23. */
export const BROKEN_ANATOMY = joinLines([
  "node:",
  "  uri: global.component.button",
  "  styles:",
  "    motion.property: [background-color, color]",
]);
