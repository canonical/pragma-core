/**
 * Checking that a provider answers every field the contract declares, not
 * only that its schema has them: one operation selects them all, from the
 * contract's own schema, and runs against the provider.
 */

import {
  buildSchema,
  type GraphQLSchema,
  getNamedType,
  isInterfaceType,
  isLeafType,
  isNonNullType,
  isObjectType,
} from "graphql";
import { readContractSdl } from "../lib/contractSdl.js";
import type { ConformanceExecute, ContractFieldSample } from "./types.js";

/**
 * One query selecting every field of every type `schema` declares, walking
 * from its query root. A type already on the current path is not expanded
 * again — `__typename` stands in for it — so the walk ends, and every field
 * is still reached from somewhere. Required arguments come from `required`,
 * by schema coordinate; every other argument is left to its default.
 */
export const selectEverything = (
  schema: GraphQLSchema,
  required: Readonly<Record<string, string>>,
): { query: string; coordinates: Set<string> } => {
  const coordinates = new Set<string>();
  const selectType = (typeName: string, path: readonly string[]): string => {
    const type = schema.getType(typeName);
    if (
      path.includes(typeName) ||
      !(isObjectType(type) || isInterfaceType(type))
    ) {
      return "{ __typename }";
    }
    const fields = Object.values(type.getFields()).map((field) => {
      const coordinate = `${typeName}.${field.name}`;
      coordinates.add(coordinate);
      const needs = field.args.some(
        (arg) => isNonNullType(arg.type) && arg.defaultValue === undefined,
      );
      const args = needs ? (required[coordinate] ?? "") : "";
      const named = getNamedType(field.type);
      return isLeafType(named)
        ? `${field.name}${args}`
        : `${field.name}${args} ${selectType(named.name, [...path, typeName])}`;
    });
    return `{ ${fields.join(" ")} }`;
  };
  return { query: selectType("Query", []), coordinates };
};

/**
 * Run one operation selecting every field of every type the contract
 * declares against a provider, with `sample` supplying the arguments the
 * contract makes required. Returns the execution's error messages, and a
 * line for each root lookup that found nothing (a sample naming nothing
 * would make the check pass vacuously); an empty list means every field
 * answered.
 *
 * @note Impure: reads the contract SDL and runs one operation through
 * `execute`.
 */
export const checkContractFields = async (
  execute: ConformanceExecute,
  sample: ContractFieldSample,
): Promise<string[]> => {
  const { query } = selectEverything(buildSchema(readContractSdl()), {
    "Query.node": `(id: ${JSON.stringify(sample.node)})`,
    "Query.ontology": `(prefix: ${JSON.stringify(sample.prefix)})`,
    "Query.ontologyClass": `(uri: ${JSON.stringify(sample.ontologyClass)})`,
    "Query.ontologyProperty": `(uri: ${JSON.stringify(sample.ontologyProperty)})`,
    "EntityMeta.field": `(name: ${JSON.stringify(sample.field)})`,
    "Query.search": `(text: ${JSON.stringify(sample.search)})`,
  });
  const result = await execute(query);
  const search = result.data?.search as
    | { readonly edges: readonly unknown[] }
    | null
    | undefined;
  return [
    ...(result.errors ?? []).map((error) => error.message),
    ...["node", "ontology", "ontologyClass", "ontologyProperty"]
      .filter((root) => (result.data?.[root] ?? null) === null)
      .map((root) => `Query.${root} found nothing for the sample`),
    ...((search?.edges.length ?? 0) === 0
      ? ["Query.search found nothing for the sample"]
      : []),
  ];
};
