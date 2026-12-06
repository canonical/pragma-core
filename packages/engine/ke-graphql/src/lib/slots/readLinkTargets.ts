// =============================================================================
// The links of a text: how a text says which things it mentions. A link is a
// Markdown inline link, `[words](target)` or `[words](<target>)` (an image's
// `![words](target)` included), or an autolink, `<target>` where the target
// starts with a scheme or a prefix and a colon. Nothing else in the text is
// read: a bare IRI or a name in running prose is not a link, so no mention is
// guessed.
// =============================================================================

/**
 * One alternation, so the links come in the order they appear: an inline
 * link's target in angle brackets (1) or bare (2), then an autolink's (3).
 */
const LINK =
  /\]\(\s*(?:<([^<>\n]*)>|([^\s()<>]+))|<([A-Za-z][A-Za-z0-9+.-]*:[^\s<>]*)>/g;

/**
 * The targets of the text's first `limit` links, in the order they appear,
 * as written. A link with an empty target counts as read and yields nothing.
 * Pure.
 */
export default function readLinkTargets(text: string, limit: number): string[] {
  const targets: string[] = [];
  let read = 0;
  for (const match of text.matchAll(LINK)) {
    if (read === limit) {
      break;
    }
    read += 1;
    const target = (match[1] ?? match[2] ?? match[3]) as string;
    if (target !== "") {
      targets.push(target);
    }
  }
  return targets;
}
