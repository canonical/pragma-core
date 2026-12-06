import { describe, expect, it } from "vitest";
import * as testing from "./conformance/index.js";
import * as main from "./index.js";

describe("the package's entries", () => {
  it("keeps the main entry to the contract and its check", () => {
    expect(Object.keys(main).sort()).toEqual([
      "readContractSdl",
      "readContractShapes",
      "satisfiesContract",
    ]);
  });

  it("serves the conformance tools from the testing entry", () => {
    expect(Object.keys(testing).sort()).toEqual([
      "CONFORMANCE_CORPUS",
      "checkContractFields",
      "checkCorpusLists",
      "checkCorpusSearch",
      "checkCorpusSlots",
    ]);
  });
});
