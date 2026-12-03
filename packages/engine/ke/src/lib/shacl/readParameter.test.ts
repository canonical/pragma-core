import { describe, expect, it } from "vitest";
import indexTurtle from "../../../testing/indexTurtle.js";
import readParameter from "./readParameter.js";
import type { ReadScope } from "./types.js";

describe("readParameter", () => {
  it("reads one constraint per parameter value, with its references", async () => {
    const graph = await indexTurtle(`ex:s sh:node ex:a, ex:b .`);
    const scope = {
      graph,
      shape: { termType: "NamedNode", value: "http://example.org/s" },
      registerShape: (term) => term.value,
    } as ReadScope;
    const drafts = readParameter(
      scope,
      "node",
      "NodeConstraintComponent",
      () => () => ({ pattern: "" }),
      (value) => [value],
    );
    expect(
      drafts.map((draft) => [draft.component, draft.references]).sort(),
    ).toEqual([
      [
        "http://www.w3.org/ns/shacl#NodeConstraintComponent",
        ["http://example.org/a"],
      ],
      [
        "http://www.w3.org/ns/shacl#NodeConstraintComponent",
        ["http://example.org/b"],
      ],
    ]);
    expect(
      readParameter(scope, "node", "NodeConstraintComponent", () => () => ({
        pattern: "",
      }))[0]?.references,
    ).toEqual([]);
  });
});
