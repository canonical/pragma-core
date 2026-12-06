/**
 * A code span: a run of backticks, then the shortest text up to a run of the
 * same length. Its text is code, so a link in it is not read.
 */
const CODE_SPAN = /(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g;

/**
 * One alternation, so the links come in the order they appear: an inline
 * link's target in angle brackets (1) or bare (2), then an autolink's (3). A
 * link starts after an even number of backslashes, so an escaped `[` or `<`
 * starts none, and an inline link's text is in brackets, with no unescaped
 * bracket inside.
 */
const LINK =
  /(?<=(?:^|[^\\])(?:\\\\)*)(?:!?\[(?:[^[\]\\]|\\[\s\S])*\]\(\s*(?:<([^<>\n]*)>|([^\s()<>]+))|<([A-Za-z][A-Za-z0-9+.-]*:[^\s<>]*)>)/g;

/**
 * The targets of a text's first `limit` links, in the order they appear, as
 * written: how a text says which things it mentions. A link is a Markdown
 * inline link, `[words](target)` or `[words](<target>)` (an image's
 * `![words](target)` included), or an autolink, `<target>` where the target
 * starts with a scheme or a prefix and a colon. A link inside a code span,
 * or behind a backslash, is not one, and nothing else in the text is read: a
 * bare IRI or a name in running prose is not a link, so no mention is
 * guessed. A link with an empty target counts as read and yields nothing.
 * Pure.
 */
export default function readLinkTargets(text: string, limit: number): string[] {
  const targets: string[] = [];
  let read = 0;
  for (const match of text.replace(CODE_SPAN, " ").matchAll(LINK)) {
    if (read === limit) {
      break;
    }
    read += 1;
    const target = (match.at(1) ?? match.at(2) ?? match.at(3)) as string;
    if (target !== "") {
      targets.push(target);
    }
  }
  return targets;
}
