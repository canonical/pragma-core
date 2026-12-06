import { type Document, LineCounter, parseDocument } from "yaml";
import AnatomySyntaxError from "./AnatomySyntaxError.js";
import {
  DUPLICATE_KEY_REASON,
  MULTIPLE_DOCUMENTS_REASON,
  TOO_DEEP_REASON,
} from "./constants.js";
import findDuplicateKey from "./findDuplicateKey.js";
import findTooDeepNesting from "./findTooDeepNesting.js";

/**
 * Parse anatomy text into a YAML document, and reject text that is not
 * well-formed YAML: the `yaml` package records a syntax error on the document
 * instead of throwing, and a second `---` document is one of those errors; a
 * key repeated within one mapping is found afterwards, in linear time. Text
 * nested deeper than an anatomy is ({@link TOO_DEEP_REASON}) is refused
 * before it is parsed. The first problem is thrown as an `AnatomySyntaxError`
 * with its line and column. Every consumer that parses anatomy text parses it
 * here, so they all reject the same text the same way.
 *
 * Pass a fresh `lineCounter` to map other offsets in the document to lines
 * and columns afterwards.
 *
 * @note Impure: records the text's line starts in `lineCounter`.
 * @throws AnatomySyntaxError when the text holds a YAML syntax error.
 */
export default function parseAnatomyDocument(
  text: string,
  lineCounter: LineCounter = new LineCounter(),
): Document {
  const deep = findTooDeepNesting(text);
  if (deep !== undefined) {
    const { line, col } = locateOffset(text, deep);
    throw new AnatomySyntaxError(TOO_DEEP_REASON, line, col);
  }
  // The package's own duplicate-key check is quadratic in a mapping's keys;
  // the linear one below gives the same refusal.
  const document = parseDocument(text, {
    lineCounter,
    prettyErrors: false,
    uniqueKeys: false,
  });
  const error = document.errors.at(0);
  if (error !== undefined) {
    const { line, col } = lineCounter.linePos(error.pos[0]);
    const reason =
      error.code === "MULTIPLE_DOCS"
        ? MULTIPLE_DOCUMENTS_REASON
        : error.message;
    throw new AnatomySyntaxError(reason, line, col);
  }
  const duplicate = findDuplicateKey(document);
  if (duplicate !== undefined) {
    const { line, col } = lineCounter.linePos(duplicate);
    throw new AnatomySyntaxError(DUPLICATE_KEY_REASON, line, col);
  }
  return document;
}

/** The line and column (both from 1) of an offset in text. */
function locateOffset(
  text: string,
  offset: number,
): { line: number; col: number } {
  const before = text.slice(0, offset);
  const lineStart = before.lastIndexOf("\n") + 1;
  return {
    line: before.split("\n").length,
    col: offset - lineStart + 1,
  };
}
