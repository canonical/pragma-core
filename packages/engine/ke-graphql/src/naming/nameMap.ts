// =============================================================================
// The GraphQL naming rules: pluralization, casing and verb stripping. Grouped
// here because the compiler applies them together when it maps OWL names to
// GraphQL names, and a tool deriving those names imports them from the
// `naming` subpath. This file imports nothing, so the subpath loads it alone.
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
