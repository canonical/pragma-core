import { compactUri } from "./compactUri.js";

/** `PN_CHARS_BASE`, as the body of a character class: the letters of a name. */
const BASE =
  "A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00F6\\u00F8-\\u02FF\\u0370-\\u037D\\u037F-\\u1FFF\\u200C-\\u200D\\u2070-\\u218F\\u2C00-\\u2FEF\\u3001-\\uD7FF\\uF900-\\uFDCF\\uFDF0-\\uFFFD\\u{10000}-\\u{EFFFF}";

/** `PN_CHARS` beyond the letters and `_`, as the body of a character class. */
const TAIL = "\\-0-9\\u00B7\\u0300-\\u036F\\u203F-\\u2040";

/** A character a name may start with. */
const NAME_START = new RegExp(`^[${BASE}_0-9:]$`, "u");

/** A character a name may hold after its first, besides `.`. */
const NAME_CHAR = new RegExp(`^[${BASE}_${TAIL}:]$`, "u");

/** The characters a local name may carry only behind a backslash. */
const ESCAPABLE = new Set("_~.-!$&'()*+,;=/?#@%");

/** `PN_PREFIX`: a letter, then name characters or dots, never ending in a dot. */
const PREFIX = new RegExp(
  `^(?:[${BASE}](?:[${BASE}_${TAIL}.]*[${BASE}_${TAIL}])?)?$`,
  "u",
);

/** The printable characters an `<iri>` cannot hold literally. */
const IRI_FORBIDDEN = new Set('<>"{}|^`\\');

/**
 * Write `char` as an `<iri>` may hold it: as itself, or as `\uXXXX` when it is
 * a space, a control character or one of `<>"{}|^`\`.
 */
function escapeIriChar(char: string): string {
  const code = char.codePointAt(0) ?? 0;
  const control = code <= 0x20 || (code >= 0x7f && code < 0xa0);
  if (!control && !IRI_FORBIDDEN.has(char)) return char;
  return `\\u${code.toString(16).toUpperCase().padStart(4, "0")}`;
}

/** Whether `char` may stand unescaped at `index` of a local name `length` long. */
function isPlainLocalChar(
  char: string,
  index: number,
  length: number,
): boolean {
  if (index === 0) return NAME_START.test(char);
  if (char === ".") return index < length - 1;
  return NAME_CHAR.test(char);
}

/** Whether `chars` are the two hex digits of a percent-encoded byte. */
function isHexPair(chars: readonly string[]): boolean {
  return /^[0-9A-Fa-f]{2}$/.test(chars.join(""));
}

/**
 * Write a local name as Turtle's `PN_LOCAL`, or `undefined` when it cannot be.
 *
 * A character the grammar forbids at its position is written behind a
 * backslash when the grammar allows that (`/`, `#`, a leading `-`, a trailing
 * `.`, …). A `%` followed by two hex digits stays as it is, because a prefixed
 * name keeps percent-encoding verbatim in the IRI it expands to. Any other
 * character, such as a space, has no escape, so the name has no prefixed form.
 */
function escapeLocal(local: string): string | undefined {
  const chars = Array.from(local);
  let out = "";
  for (const [index, char] of chars.entries()) {
    const encoded =
      char === "%" && isHexPair(chars.slice(index + 1, index + 3));
    if (encoded || isPlainLocalChar(char, index, chars.length)) {
      out += char;
    } else if (ESCAPABLE.has(char)) {
      out += `\\${char}`;
    } else {
      return undefined;
    }
  }
  return out;
}

/**
 * Write an IRI as a Turtle name: `prefix:local` when the prefix map covers it
 * and its local part can be written as a valid name, else `<iri>`.
 *
 * The longest matching namespace is used, as in {@link compactUri}. The local
 * part is escaped the way the Turtle grammar allows, so `ex:menu/lunch` is
 * written `ex:menu\/lunch`, which a Turtle parser reads back to the same IRI.
 * A local part no escape can save, or a prefix label the grammar does not
 * accept, falls back to the full `<iri>`, with characters an IRI reference
 * cannot hold literally written as `\uXXXX`.
 *
 * @param iri - The absolute IRI to write.
 * @param prefixes - A map of prefix to namespace IRI.
 * @returns `name`, a Turtle `PrefixedName` or `IRIREF` that parses back to
 *   `iri`, and `prefix`, the label it uses, which a document must declare;
 *   absent for an `IRIREF`.
 */
export default function writeTurtleName(
  iri: string,
  prefixes: Readonly<Record<string, string>>,
): { readonly name: string; readonly prefix?: string } {
  const compact = compactUri(iri, prefixes);
  if (compact !== iri) {
    const colon = compact.indexOf(":");
    const prefix = compact.slice(0, colon);
    const local = escapeLocal(compact.slice(colon + 1));
    if (local !== undefined && PREFIX.test(prefix)) {
      return { name: `${prefix}:${local}`, prefix };
    }
  }
  return { name: `<${Array.from(iri, escapeIriChar).join("")}>` };
}
