/**
 * @canonical/ke-graphql — OWL → GraphQL compiler for the ke triple store.
 *
 * The root export is schema + resolvers + local execution only:
 * no server, no HTTP, no GraphiQL. The fetch handler lives behind the
 * `@canonical/ke-graphql/http` subpath export, so consumers that only
 * need the schema never load HTTP code.
 *
 * @example
 * ```ts
 * import { createStore } from "@canonical/ke";
 * import { compile, executeLocal } from "@canonical/ke-graphql";
 *
 * const store = await createStore({
 *   sources: ["./ontology.ttl", "./data/*.ttl"],
 *   prefixes: { ds: "https://ds.canonical.com/" },
 * });
 * const { schema, createContext } = await compile(store);
 * const result = await executeLocal({
 *   schema,
 *   source: "{ __typename }",
 *   contextValue: createContext(store),
 * });
 * ```
 *
 * @module ke-graphql
 */

export * from "./lib/index.js";
