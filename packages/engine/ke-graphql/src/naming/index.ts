/**
 * @canonical/ke-graphql/naming — the rules the compiler names GraphQL fields
 * by, for a tool that derives a name to find it in a compiled schema, so the
 * names it derives are the names the schema has:
 *
 * - `stripVerbPrefix` and `pluralize` give a property's field name, singular
 *   and list;
 * - `camelize` gives a class's root lookup name from its type name, and
 *   `pluralizeSingular` turns that into its root listing name.
 *
 * The compiler imports the rules from this barrel too. Their module imports
 * nothing, so the subpath loads it alone: never the compiler, a store or WASM.
 *
 * @module naming
 */

export {
  camelize,
  pluralize,
  pluralizeSingular,
  stripVerbPrefix,
} from "./nameMap.js";
