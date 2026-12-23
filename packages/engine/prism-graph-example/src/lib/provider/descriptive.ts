/**
 * `_meta.title` by hand.
 *
 * The contract makes `title(lang: String = "en"): String!` NON-NULL, so every
 * provider owes a total fallback chain — there is no "no title" answer. This
 * file is that chain, written out longhand with no compiler involved. It is
 * the honest test of the base: if computing the fallback by hand were
 * awkward, the base would be wrong.
 */

import type { LangMap } from "./types.js";

/**
 * The IRI's local name: everything after the last `#` or `/`. Empty when the
 * IRI ends in a separator — which is why `resolveTitle` has a tier below this.
 */
export const localName = (uri: string): string =>
  uri.slice(Math.max(uri.lastIndexOf("#"), uri.lastIndexOf("/")) + 1);

/**
 * The asserted label for a language: exact tag first, then the untagged
 * literal, then nothing. Asserted-only — `null` is a legitimate answer, and
 * an asserted empty string is a value, not a miss.
 *
 * `lang` is CLIENT-SUPPLIED, so the lookup goes through `Object.hasOwn`
 * rather than plain indexing. A plain `labels[lang]` inherits
 * `Object.prototype`, so `title(lang: "constructor")` returned a FUNCTION,
 * which `String!` cannot represent — the field errored and nulled the whole
 * node. That is the one thing `resolveTitle` promises cannot happen, reachable
 * from an argument anyone can type.
 */
const own = (labels: LangMap | undefined, key: string): string | undefined =>
  labels !== undefined && Object.hasOwn(labels, key) ? labels[key] : undefined;

export const resolveLabel = (
  labels: LangMap | undefined,
  lang: string,
): string | null => own(labels, lang) ?? own(labels, "") ?? null;

/**
 * The best text for a language: the asserted label for it, else the untagged
 * one, else the least tag's. Empty and blank strings are no text and never
 * answer.
 */
export const resolveText = (
  labels: LangMap | undefined,
  lang: string,
): string | null => {
  const usable: LangMap = Object.fromEntries(
    Object.entries(labels ?? {}).filter(([, value]) => value.trim() !== ""),
  );
  // Any other language: the least tag's, so the answer never depends on the
  // order the map was written in.
  const tag = Object.keys(usable).sort()[0];
  return (resolveLabel(usable, lang) ??
    (tag === undefined ? null : usable[tag])) as string | null;
};

/**
 * The total title chain: {@link resolveText}, then the IRI's local name, then
 * the whole IRI, then the GraphQL typename. `uri` is null for an embeddable,
 * which has no identity to fall back to — that is the only path that reaches
 * the typename tier.
 */
export const resolveTitle = (
  labels: LangMap | undefined,
  lang: string,
  uri: string | null,
  typename: string,
): string => {
  const text = resolveText(labels, lang);
  if (text !== null) {
    return text;
  }
  if (uri === null) {
    return typename;
  }
  return localName(uri) || uri;
};
