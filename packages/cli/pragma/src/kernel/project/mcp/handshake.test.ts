/**
 * The MCP handshake pragma sends: its orientation, the question → tool index
 * its own nouns generate, and the hard size ceiling its registry must fit
 * WHOLE. The generator is tested in prism over an example graph; these cases
 * pin what pragma's data makes of it.
 */

import { describe, expect, it } from "vitest";
import { CONVENTIONS } from "../../../../../prism/src/capabilities/capabilities/catalog.js";
import { capabilities } from "../../../../../prism/src/capabilities/index.js";
import { installedDistribution } from "../../../../../prism/src/kernel/distribution/registry.js";
import {
  buildInstructions,
  INSTRUCTIONS_MAX_CHARS,
} from "../../../../../prism/src/kernel/project/mcp/instructions.js";
import { toolName } from "../../../../../prism/src/kernel/spec/emitSurface.js";
import type { VerbSpec } from "../../../../../prism/src/kernel/spec/types.js";

/** The sentence pragma declares about blocks, in its orientation. */
const BLOCKS_SENTENCE =
  installedDistribution().config.orientation?.notes?.[0] ?? "";

describe("pragma's handshake orientation (PROTECTED)", () => {
  const reads = capabilities
    .flatMap((module) => module.verbs)
    .filter(
      (verb) =>
        !verb.hidden && verb.capability.mcp.expose && !verb.capability.mutates,
    );
  const isTrio = (verb: VerbSpec): boolean =>
    ["list", "lookup", "sample"].includes(verb.path[1] ?? "");

  it("indexes every standalone read of its nouns by the question it answers", () => {
    const text = buildInstructions(capabilities);
    for (const verb of reads.filter((v) => !isTrio(v))) {
      const clause = (verb.useWhen as string).replace(/^when asked /, "");
      expect(text).toContain(`${toolName(verb.path)} — ${clause}`);
    }
    // The story that failed: asked which components use a token.
    expect(text).toMatch(/token_consumers — which components use a token/);
  });

  it("marks each noun's trio by what it really has", () => {
    const text = buildInstructions(capabilities);
    expect(text).toMatch(/block\*/); // has a sample
    expect(text).toMatch(/\btier,/); // list + lookup, no sample
    expect(text).toMatch(/implementation†/); // list only
  });

  it("fits its whole registry inside the hard ceiling clients cut at", () => {
    const dropped: number[] = [];
    const text = buildInstructions(capabilities, (count) =>
      dropped.push(count),
    );
    expect(text.length).toBeLessThanOrEqual(INSTRUCTIONS_MAX_CHARS);
    expect(
      dropped,
      "pragma's own index no longer fits — tighten a useWhen sentence; the 2,000 ceiling is what clients keep",
    ).toEqual([]);
  });

  it("says which tools read components, patterns, layouts and subcomponents", () => {
    // People ask about "components"; the tools are named for blocks.
    const text = buildInstructions(capabilities);
    expect(text).toContain(BLOCKS_SENTENCE);
    expect(BLOCKS_SENTENCE).toMatch(/components.*block_list/i);
    // Said in the handshake and in `block_list`'s own description — not a
    // third time in the catalogue's conventions.
    expect(Object.values(CONVENTIONS)).not.toContain(BLOCKS_SENTENCE);
  });
});
