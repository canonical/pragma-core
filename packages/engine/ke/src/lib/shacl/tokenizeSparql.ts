import type { SparqlToken, SparqlTokenKind } from "./types.js";

const LOCAL_ESCAPE = String.raw`\\[_~.\-!$&'()*+,;=/?#@%]`;
const PERCENT = "%[0-9A-Fa-f]{2}";
const LOCAL_START = String.raw`(?:[\p{L}\p{N}_:]|${PERCENT}|${LOCAL_ESCAPE})`;
const LOCAL_MIDDLE = String.raw`(?:[\p{L}\p{N}_:.\-·]|${PERCENT}|${LOCAL_ESCAPE})`;
const LOCAL_END = String.raw`(?:[\p{L}\p{N}_:\-·]|${PERCENT}|${LOCAL_ESCAPE})`;
const PREFIX = String.raw`(?:\p{L}(?:[\p{L}\p{N}_.\-·]*[\p{L}\p{N}_\-·])?)?`;

/** The token patterns, tried in order at each position. */
const PATTERNS: Array<[SparqlTokenKind, string]> = [
  ["space", String.raw`\s+`],
  ["comment", "#[^\\n]*"],
  ["string", String.raw`"""(?:[^"\\]|\\[\s\S]|"(?!""))*"""`],
  ["string", String.raw`'''(?:[^'\\]|\\[\s\S]|'(?!''))*'''`],
  ["string", String.raw`"(?:[^"\\\n]|\\.)*"`],
  ["string", String.raw`'(?:[^'\\\n]|\\.)*'`],
  ["iri", '<[^<>"{}|^`\\\\\\u0000-\\u0020]*>'],
  ["variable", String.raw`[?$][\p{L}\p{N}_·]+`],
  ["blank", String.raw`_:[\p{L}\p{N}_](?:[\p{L}\p{N}_.\-·]*[\p{L}\p{N}_\-·])?`],
  ["pname", `${PREFIX}:(?:${LOCAL_START}(?:${LOCAL_MIDDLE}*${LOCAL_END})?)?`],
  ["lang", "@[A-Za-z]+(?:-[A-Za-z0-9]+)*(?:--[A-Za-z]+)?"],
  ["word", String.raw`[\p{L}_][\p{L}\p{N}_]*`],
  ["number", String.raw`\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?`],
  ["punct", String.raw`\^\^|&&|\|\||<=|>=|!=|[\s\S]`],
];

const TOKEN = new RegExp(
  PATTERNS.map(([, pattern]) => `(${pattern})`).join("|"),
  "uy",
);

/**
 * Split a SPARQL query into tokens: whitespace, comments, strings, IRIs,
 * variables, blank nodes, prefixed names, language tags, words, numbers and
 * punctuation. Joining the texts of the tokens gives the query back, so a
 * rewrite can replace tokens and keep everything else as written.
 *
 * Strings, IRIs and comments are single tokens, so nothing inside them is
 * mistaken for a keyword or a variable.
 */
export default function tokenizeSparql(query: string): SparqlToken[] {
  const tokens: SparqlToken[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < query.length) {
    // The last pattern matches any character, so a match always exists.
    const match = TOKEN.exec(query) as RegExpExecArray;
    const group = match.findIndex((text, index) => index > 0 && text);
    const [kind] = PATTERNS.at(group - 1) as [SparqlTokenKind, string];
    tokens.push({ kind, text: match[0] });
  }
  return tokens;
}
