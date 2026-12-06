// =============================================================================
// The GraphQL naming rules: pluralization, casing, verb stripping, and
// name sanitization. Grouped here because Pass 4 applies them together when
// mapping OWL names to GraphQL names.
// =============================================================================

/** Irregular plurals the suffix rules cannot produce. */
const IRREGULAR_PLURALS: Record<string, string> = {
  child: "children",
  person: "people",
};

/**
 * Pluralize a camelCase field name:
 *   a. irregulars (child → children)
 *   b. already ends in 's' → unchanged (treated as plural: cases, donts)
 *   c. consonant + 'y' → 'ies' (category → categories)
 *   d. x/z/ch/sh → '+es' (switch → switches)
 *   e. default → '+s' (edge → edges)
 */
export const pluralize = (name: string): string => {
  // Preserve a camelCase prefix when the final word is irregular
  // (hasChild → child; implementationChild → implementationChildren).
  for (const [singular, plural] of Object.entries(IRREGULAR_PLURALS)) {
    if (name.toLowerCase() === singular) {
      return name[0] === name[0]?.toUpperCase()
        ? plural.charAt(0).toUpperCase() + plural.slice(1)
        : plural;
    }
    const suffix = singular.charAt(0).toUpperCase() + singular.slice(1);
    if (name.endsWith(suffix)) {
      return (
        name.slice(0, -suffix.length) +
        plural.charAt(0).toUpperCase() +
        plural.slice(1)
      );
    }
  }
  if (name.endsWith("s")) {
    return name;
  }
  if (/[^aeiou]y$/i.test(name)) {
    return `${name.slice(0, -1)}ies`;
  }
  if (/(x|z|ch|sh)$/i.test(name)) {
    return `${name}es`;
  }
  return `${name}s`;
};

/**
 * Pluralize a name known to be singular, such as a camelized class name for a
 * root list field. A name ending in 's' takes '+es' like x/z/ch/sh
 * (status → statuses, lens → lenses); every other name follows
 * {@link pluralize}. Unlike {@link pluralize}, which reads a property name
 * already ending in 's' as plural, this never returns its input, so a class's
 * list field never takes the name of its lookup field.
 */
export const pluralizeSingular = (name: string): string =>
  name.endsWith("s") ? `${name}es` : pluralize(name);

/**
 * Camelize a PascalCase name: lower-case its leading capital, or its leading
 * run of capitals as one word (SKU → sku, HTTPServer → httpServer,
 * IOStream → ioStream, Product → product). In a run followed by a lower-case
 * letter, the last capital starts the next word and stays; a run followed by
 * a lone lower-case 's' is a plural acronym and is lower-cased whole
 * (URLs → urls, IDs → ids).
 */
export const camelize = (name: string): string =>
  name.replace(
    /^[A-Z]{2,}s(?=[A-Z]|[^A-Za-z]|$)|^[A-Z]+(?=[A-Z][a-z]|[^A-Za-z]|$)|^[A-Z]/,
    (head) => head.toLowerCase(),
  );

/**
 * Strip a leading "has"/"is" verb from a field name and camelize the rest
 * (hasEdge → edge, hasURL → url).
 */
export const stripVerbPrefix = (name: string): string => {
  for (const prefix of ["has", "is"]) {
    if (
      name.startsWith(prefix) &&
      name.length > prefix.length &&
      name[prefix.length] === name[prefix.length]?.toUpperCase()
    ) {
      return camelize(name.slice(prefix.length));
    }
  }
  return name;
};

/**
 * Make a string a legal GraphQL name: [_a-zA-Z][_a-zA-Z0-9]*, excluding the
 * introspection-reserved "__" prefix.
 * Invalid characters (dots, dashes, unicode) become underscores; a leading
 * digit gets an underscore prefix; an empty result becomes "_"; a leading
 * underscore RUN collapses to one, because `__typename` is lexically legal
 * and only `validateSchema` rejects it. Callers emit a diagnostic when the
 * result differs from the input.
 */
export const sanitizeGraphQLName = (name: string): string => {
  const cleaned = name.replace(/[^_a-zA-Z0-9]/g, "_");
  if (cleaned.length === 0) {
    return "_";
  }
  const legal = /^[_a-zA-Z]/.test(cleaned) ? cleaned : `_${cleaned}`;
  // GraphQL reserves the leading "__" for introspection. Such a name is
  // lexically legal, so type construction succeeds and `validateSchema`
  // rejects it later with a C003 that names neither the term nor its IRI —
  // the leading underscore run collapses to one so the caller's M002 reports
  // the rename against the source that asked for it.
  return legal.replace(/^__+/, "_");
};

/**
 * Make a Turtle namespace prefix a legal GraphQL name COMPONENT for
 * composed names (`prefixing: "all"` field names, M004 type renames).
 * A legal Turtle prefix may carry characters GraphQL forbids ('-', '.'):
 * segments split on them are camel-joined (`ds-global` → `dsGlobal`) so the
 * composed name stays legal AND readable, then sanitized for the residue
 * camel-joining cannot fix (a digit-leading or empty prefix).
 */
export const sanitizePrefixComponent = (prefix: string): string => {
  const segments = prefix.split(/[^_a-zA-Z0-9]+/).filter((s) => s.length > 0);
  const joined = segments
    .map((s, i) => (i === 0 ? s : s.charAt(0).toUpperCase() + s.slice(1)))
    .join("");
  return sanitizeGraphQLName(joined);
};
