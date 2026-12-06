import { buildSchema } from "graphql";
import { readContractSdl } from "../lib/contractSdl.js";
import selectEverything from "./selectEverything.js";
import type { ConformanceExecute, ContractFieldSample } from "./types.js";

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
export default async function checkContractFields(
  execute: ConformanceExecute,
  sample: ContractFieldSample,
): Promise<string[]> {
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
}
