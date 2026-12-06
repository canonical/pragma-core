/**
 * @canonical/ke-graphql/naming — the rules the compiler names GraphQL types
 * and fields by. A tool that derives a field name from an RDF property, to
 * find it in a compiled schema, imports them from here instead of copying
 * them, so the names it derives are the names the schema has. The subpath
 * loads these pure string functions alone, never the compiler or a store.
 *
 * @module naming
 */

export {
  camelize,
  pluralize,
  pluralizeSingular,
  sanitizeGraphQLName,
  stripVerbPrefix,
} from "../lib/compiler/nameMap.js";
