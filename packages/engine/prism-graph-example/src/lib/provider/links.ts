/**
 * The links of a text, by hand: how a text says which things it mentions. A
 * link is a Markdown inline link, `[words](target)` or `[words](<target>)` (an
 * image's `![words](target)` included), or an autolink, `<target>` where the
 * target starts with a scheme or a prefix and a colon. Nothing else is read,
 * so no mention is guessed.
 */

/**
 * One alternation, so the links come in the order they appear: an inline
 * link's target in angle brackets (1) or bare (2), then an autolink's (3).
 */
const LINK =
  /\]\(\s*(?:<([^<>\n]*)>|([^\s()<>]+))|<([A-Za-z][A-Za-z0-9+.-]*:[^\s<>]*)>/g;

/**
 * The targets of the text's first `limit` links, in order, as written. A
 * link with an empty target counts as read and yields nothing.
 */
export const readLinkTargets = (text: string, limit: number): string[] =>
  [...text.matchAll(LINK)]
    .slice(0, limit)
    .map((match) => (match[1] ?? match[2] ?? match[3]) as string)
    .filter((target) => target !== "");

/**
 * A link target with its percent-escapes read, or as written when an escape
 * is broken.
 */
export const decodeTarget = (target: string): string => {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
};
