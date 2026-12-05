/**
 * pragma's declared vocabulary, against the graph it ships: the terms the
 * program reads its entities and prompts with exist in that graph.
 */

import { describe, expect, it } from "vitest";
import { embeddedManifest } from "../../../prism/src/kernel/runtime/graphpack/embedded.js";
import { VOCABULARY } from "../../../prism/src/kernel/vocabulary.js";
import { dataNq } from "../embedded/pack.generated.js";

describe("the shipped declaration", () => {
  it("declares the name property entities are addressed by", () => {
    expect(VOCABULARY?.altName).toBe("ds:name");
  });

  it("names a property the shipped pack actually carries", () => {
    // The declaration and the committed pack are produced independently, and
    // NOTHING makes the pack follow the declaration: `contentHash` covers pack
    // sources only, and `buildPack` reuses any complete cache directory, so
    // editing `altName` here re-mints no index and `sources update` cannot
    // repair the mismatch. Left silent, the CLI would offer the old property's
    // tokens from the index and match the new one in every lookup.
    //
    // So expand the declared term through the pack's OWN manifest and look for
    // it as a predicate in the pack's data. The prompt terms get no such check
    // — they are a read contract, and this graph carries no prompt entities.
    const [prefix, local] = (VOCABULARY?.altName ?? "").split(":");
    const namespace = embeddedManifest().prefixes[prefix ?? ""];
    expect(namespace, `pack binding for \`${prefix}:\``).toBeDefined();
    expect(
      dataNq.includes(` <${namespace}${local}> `),
      `\`${VOCABULARY?.altName}\` used as a predicate in the shipped pack`,
    ).toBe(true);
  });

  it("declares the prompt entity shape, value for value", () => {
    expect(VOCABULARY?.prompt).toEqual({
      type: "ds:Prompt",
      body: "ds:promptBody",
      argument: "ds:promptArgument",
      argName: "ds:argName",
      argRequired: "ds:argRequired",
    });
  });
});
