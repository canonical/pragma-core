// =============================================================================
// The gate of record: this provider's SDL must subsume the authored contract,
// AND its runtime views must actually answer what that SDL promises.
//
// The contract half of the SDL is read live from @canonical/prism-contract on
// every run, and `readProviderSdl()` prepends it, so the schema half of this
// gate can only ever fail on the extension: a field added to the contract
// tomorrow is in this provider's schema the moment it lands, with nothing
// behind it. So the second half EXECUTES: every field of every type the
// contract declares, selected from the contract's own schema rather than from
// a list, run against this provider with no error.
// =============================================================================

import { readContractSdl, satisfiesContract } from "@canonical/prism-contract";
import { buildSchema, graphql } from "graphql";
import { describe, expect, it } from "vitest";
import {
  createExampleProvider,
  MULTILINGUAL_ENTITY_URI,
  readProviderSdl,
} from "../../lib/provider/index.js";
import { listCoordinates, selectEverything } from "../selectEverything.js";

describe("satisfiesContract(readProviderSdl())", () => {
  it("reports zero violations", () => {
    expect(
      satisfiesContract(readProviderSdl()).violations.map(
        (violation) => `${violation.code}: ${violation.message}`,
      ),
    ).toEqual([]);
  });
});

describe("the extension is a superset, not a redefinition", () => {
  it("keeps every contract root field reachable and adds none", () => {
    const { schema } = createExampleProvider();
    expect(
      Object.keys(schema.getQueryType()?.getFields() ?? {}).sort(),
    ).toEqual([
      "node",
      "ontologies",
      "ontology",
      "ontologyClass",
      "ontologyProperty",
    ]);
  });
});

describe("every contract field answers", () => {
  const contract = buildSchema(readContractSdl());
  const { query, coordinates } = selectEverything(contract, {
    "Query.node": `(id: "${MULTILINGUAL_ENTITY_URI}")`,
    "Query.ontology": `(prefix: "metro")`,
    "Query.ontologyClass": `(uri: "metro:Station")`,
    "Query.ontologyProperty": `(uri: "metro:servesLine")`,
    "EntityMeta.field": `(name: "platformCount")`,
  });

  it("selects every field of every type the contract declares", () => {
    expect([...coordinates].sort()).toEqual(listCoordinates(contract).sort());
  });

  it("executes the whole selection with no error", async () => {
    const { schema, rootValue } = createExampleProvider();
    const result = await graphql({ schema, source: query, rootValue });
    expect(result.errors?.map((error) => error.message) ?? []).toEqual([]);
    expect(result.data?.node).not.toBeNull();
    expect(result.data?.ontologyClass).not.toBeNull();
    expect(result.data?.ontologyProperty).not.toBeNull();
  });
});
