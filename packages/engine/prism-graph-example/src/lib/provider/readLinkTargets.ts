/** How much of a text is read for links, in UTF-16 code units. */
const MAX_LINK_TEXT = 100_000;

/** An autolink's target: a scheme or a prefix, a colon, then no space. */
const AUTOLINK = /^[A-Za-z][A-Za-z0-9+.-]*:[^\s<>]*$/;

/**
 * Where the first character `stop` matches is, from `start` on, or the
 * text's length when none does.
 */
const findStop = (text: string, start: number, stop: RegExp): number => {
  let index = start;
  while (index < text.length && !stop.test(text.charAt(index))) index += 1;
  return index;
};

/** The ASCII punctuation a backslash escapes. */
const ESCAPABLE = /[!-/:-@[-`{-~]/;

/** A run of backticks: where it starts and how long it is. */
interface Run {
  readonly start: number;
  readonly length: number;
}

/**
 * The text with each code span replaced by a space, in one pass: a run of
 * backticks opens a span that the next run of the same length closes; a run
 * no later run matches is plain text. Each run length keeps a cursor into
 * its runs, which only moves forward, so the work is linear in the text.
 */
const blankCodeSpans = (text: string): string => {
  const runs: Run[] = [];
  for (let index = 0; index < text.length; ) {
    if (text.charAt(index) !== "`") {
      index += 1;
      continue;
    }
    const start = index;
    while (text.charAt(index) === "`") index += 1;
    runs.push({ start, length: index - start });
  }
  const byLength = new Map<number, number[]>();
  runs.forEach((run, at) => {
    const same = byLength.get(run.length);
    if (same === undefined) byLength.set(run.length, [at]);
    else same.push(at);
  });
  const cursors = new Map<number, number>();
  const parts: string[] = [];
  let copied = 0;
  for (let at = 0; at < runs.length; ) {
    const run = runs.at(at) as Run;
    const same = byLength.get(run.length) as number[];
    let cursor = cursors.get(run.length) ?? 0;
    while (cursor < same.length && (same.at(cursor) as number) <= at) {
      cursor += 1;
    }
    cursors.set(run.length, cursor);
    const closing = same.at(cursor);
    if (closing === undefined) {
      at += 1;
      continue;
    }
    const close = runs.at(closing) as Run;
    parts.push(text.slice(copied, run.start), " ");
    copied = close.start + close.length;
    at = closing + 1;
  }
  parts.push(text.slice(copied));
  return parts.join("");
};

/**
 * Where each `[` closes: its matching `]`, nesting counted, escaped brackets
 * skipped, in one pass with a stack.
 */
const matchBrackets = (text: string): Map<number, number> => {
  const closes = new Map<number, number>();
  const open: number[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (char === "\\") {
      index += 1;
    } else if (char === "[") {
      open.push(index);
    } else if (char === "]") {
      const start = open.pop();
      if (start !== undefined) closes.set(start, index);
    }
  }
  return closes;
};

/**
 * An inline link's destination from `start`, just after its `(`: after any
 * white space, the text up to `>` when it opens with `<`, else the text up to
 * white space or an unmatched `)`, parentheses nesting, each backslash-escaped
 * punctuation character read as itself. Where the destination ends, too.
 */
const readDestination = (
  text: string,
  start: number,
): { target: string; end: number } => {
  let index = start;
  while (/\s/.test(text.charAt(index))) index += 1;
  if (text.charAt(index) === "<") {
    const close = findStop(text, index + 1, /[<>\n]/);
    return text.charAt(close) === ">"
      ? { target: text.slice(index + 1, close), end: close + 1 }
      : { target: "", end: index + 1 };
  }
  const target: string[] = [];
  let depth = 0;
  while (index < text.length) {
    const char = text.charAt(index);
    if (char === "\\" && ESCAPABLE.test(text.charAt(index + 1))) {
      target.push(text.charAt(index + 1));
      index += 2;
      continue;
    }
    if (/[\s<>]/.test(char) || (char === ")" && depth === 0)) break;
    depth += char === "(" ? 1 : char === ")" ? -1 : 0;
    target.push(char);
    index += 1;
  }
  return { target: target.join(""), end: index };
};

/**
 * The targets of a text's first `limit` links, in the order they appear:
 * how a text says which things it mentions. A link is a Markdown inline link,
 * `[words](target)` or `[words](<target>)` (an image's `![words](target)`
 * included; the words may hold balanced brackets, the target balanced or
 * escaped parentheses), or an autolink, `<target>` where the target starts
 * with a scheme or a prefix and a colon. A link inside a code span, or whose
 * `[` or `<` is escaped with a backslash, is not one, and nothing else in the
 * text is read: a bare IRI or a name in running prose is not a link, so no
 * mention is guessed. Only the text's first 100,000 UTF-16 code units are
 * read. A link with an empty target counts as read and yields nothing. Each
 * step moves forward through the text, so the work is linear in it. Pure.
 *
 * `@canonical/ke-graphql` and `@canonical/prism-graph-example` each hold this
 * identical copy, not a shared one: the example is written without the engine
 * and the engine depends on no provider.
 */
export default function readLinkTargets(text: string, limit: number): string[] {
  const read = blankCodeSpans(text.slice(0, MAX_LINK_TEXT));
  const closes = matchBrackets(read);
  const targets: string[] = [];
  let count = 0;
  let index = 0;
  while (index < read.length && count < limit) {
    const char = read.charAt(index);
    if (char === "\\") {
      index += 2;
      continue;
    }
    const close = char === "[" ? closes.get(index) : undefined;
    if (close !== undefined && read.charAt(close + 1) === "(") {
      const { target, end } = readDestination(read, close + 2);
      count += 1;
      if (target !== "") targets.push(target);
      index = end;
      continue;
    }
    if (char === "<") {
      const end = findStop(read, index + 1, /[<>\s]/);
      const target = read.slice(index + 1, end);
      if (read.charAt(end) === ">" && AUTOLINK.test(target)) {
        count += 1;
        targets.push(target);
        index = end + 1;
        continue;
      }
    }
    index += 1;
  }
  return targets;
}
