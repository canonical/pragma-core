// =============================================================================
// The two directions of the payload's names. The entity read writes an IRI as
// a name a reader of the payload can turn back into that IRI, and a writer
// turns it back: a compacted `prefix:local` whose label is in the prefix map,
// an absolute IRI that does not look like one, or `<iri>` for an absolute IRI
// that does (its scheme is a prefix label, as `urn:isbn:1` beside a prefix
// named `urn`). Kept together because each is the other's inverse.
// =============================================================================

import { compactUri } from "./compactUri.js";

/**
 * Turn a name from the payload back into its IRI: `<iri>` is the IRI inside,
 * a name whose label is in `prefixes` expands under that namespace, and
 * anything else is already an absolute IRI.
 *
 * @param name - A name {@link compactName} wrote.
 * @param prefixes - The prefix map it was written with.
 * @returns The absolute IRI.
 */
export function expandName(
  name: string,
  prefixes: Readonly<Record<string, string>>,
): string {
  if (name.startsWith("<") && name.endsWith(">")) return name.slice(1, -1);
  const colon = name.indexOf(":");
  const namespace = colon < 0 ? undefined : prefixes[name.slice(0, colon)];
  return namespace === undefined
    ? name
    : `${namespace}${name.slice(colon + 1)}`;
}

/**
 * Write an IRI as a name {@link expandName} turns back into the same IRI.
 *
 * The compacted form when it expands back to `iri`, which is every IRI a
 * namespace matches; else the IRI itself when it does not read as a compacted
 * name; else `<iri>`. So two different IRIs never share a name, and the common
 * case is the plain compacted name.
 *
 * @param iri - The absolute IRI to write.
 * @param prefixes - A map of prefix to namespace IRI.
 * @returns `prefix:local`, the IRI, or `<iri>`.
 */
export function compactName(
  iri: string,
  prefixes: Readonly<Record<string, string>>,
): string {
  const name = compactUri(iri, prefixes);
  if (name !== iri && expandName(name, prefixes) === iri) return name;
  return expandName(iri, prefixes) === iri ? iri : `<${iri}>`;
}
