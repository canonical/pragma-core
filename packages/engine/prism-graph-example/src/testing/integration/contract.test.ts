// =============================================================================
// The gate of record: this provider's SDL must subsume the authored contract,
// its runtime views must answer every field the contract declares, and it
// must answer the conformance corpus exactly as the engine does.
//
// The contract half of the SDL is read live from @canonical/prism-contract on
// every run, and `readProviderSdl()` prepends it, so the schema half of this
// gate can only ever fail on the extension: a field added to the contract
// tomorrow is in this provider's schema the moment it lands, with nothing
// behind it. So the rest EXECUTES.
// =============================================================================

import { satisfiesContract } from "@canonical/prism-contract";
import {
  CONFORMANCE_CORPUS,
  checkContractFields,
  checkCorpusLists,
  checkCorpusSearch,
  checkCorpusSlots,
} from "@canonical/prism-contract/testing";
import { graphql } from "graphql";
import { describe, expect, it } from "vitest";
import {
  createExampleProvider,
  type ExampleDataset,
  MULTILINGUAL_ENTITY_URI,
  readProviderSdl,
} from "../../lib/provider/index.js";
import { corpusToDataset } from "../corpusDataset.js";

/** Run operations against a provider over `dataset`. */
const executor = (dataset?: ExampleDataset) => {
  const { schema, rootValue } = createExampleProvider(dataset);
  return (source: string, variableValues?: Readonly<Record<string, unknown>>) =>
    graphql({ schema, source, rootValue, variableValues });
};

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
      "search",
    ]);
  });
});

describe("every contract field answers", () => {
  it("executes a selection of every field with no error", async () => {
    expect(
      await checkContractFields(executor(), {
        node: MULTILINGUAL_ENTITY_URI,
        prefix: "metro",
        ontologyClass: "metro:Station",
        ontologyProperty: "metro:servesLine",
        field: "platformCount",
        search: "north",
      }),
    ).toEqual([]);
  });
});

describe("the conformance corpus", () => {
  it("serves every slot the corpus requires, with no optional convenience", async () => {
    expect(
      await checkCorpusSlots(executor(corpusToDataset(CONFORMANCE_CORPUS))),
    ).toEqual([]);
  });

  it("finds every search of the corpus, in its order and pages", async () => {
    expect(
      await checkCorpusSearch(executor(corpusToDataset(CONFORMANCE_CORPUS))),
    ).toEqual([]);
  });

  it("lists superclasses, subclasses, classes and properties in their order and pages", async () => {
    expect(
      await checkCorpusLists(executor(corpusToDataset(CONFORMANCE_CORPUS))),
    ).toEqual([]);
  });
});
