import { MAX_FLOW_DEPTH, MAX_INDENT } from "./constants.js";

/**
 * Find where anatomy text nests past {@link MAX_FLOW_DEPTH} brackets or starts
 * a line's content past column {@link MAX_INDENT}, in one pass over the text
 * and before any parser sees it, so deep text is refused cheaply rather than
 * by exhausting the parser's stack. Brackets inside quoted scalars and
 * comments are not counted.
 *
 * @param text - The anatomy text.
 * @returns The offset of the first character past a bound, or undefined.
 */
export default function findTooDeepNesting(text: string): number | undefined {
  let depth = 0;
  let quote: string | undefined;
  let comment = false;
  let lineStart = true;
  let column = 0;
  for (let offset = 0; offset < text.length; offset += 1) {
    const char = text.charAt(offset);
    if (char === "\n") {
      comment = false;
      lineStart = true;
      column = 0;
      continue;
    }
    if (lineStart) {
      // Leading spaces and the dashes of compact sequences indent content.
      if (char === " " || char === "-") {
        column += 1;
        if (column > MAX_INDENT) return offset;
        continue;
      }
      lineStart = false;
    }
    if (comment) continue;
    if (quote !== undefined) {
      if (char === quote) quote = undefined;
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === "#") comment = true;
    else if (char === "[" || char === "{") {
      depth += 1;
      if (depth > MAX_FLOW_DEPTH) return offset;
    } else if (char === "]" || char === "}") depth = Math.max(0, depth - 1);
  }
  return undefined;
}
