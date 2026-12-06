/**
 * pragma's committed generator surface is the projection of the generators it
 * declares, as they are installed — the drift guard behind every `create`
 * param, flag, completion and MCP schema.
 */

import { describe, expect, it } from "vitest";
import { projectGeneratorSurface } from "../../../prism/scripts/codegen.js";
import { distribution } from "../../pragma.conf.js";

describe("pragma's create declaration (PROTECTED)", () => {
  it("commits the projection of exactly the generators it declares", async () => {
    const paths = (distribution.config.generators?.bindings ?? []).flatMap(
      (binding) => binding.paths,
    );
    const generators = (await distribution.loadGenerators?.()) ?? {};
    expect(projectGeneratorSurface(paths, generators)).toEqual(
      distribution.generatorSurface,
    );
  });

  it("loads a generator whose own name is each declared path", async () => {
    const generators = (await distribution.loadGenerators?.()) ?? {};
    for (const binding of distribution.config.generators?.bindings ?? []) {
      for (const commandPath of binding.paths) {
        expect(generators[commandPath]?.meta.name).toBe(commandPath);
      }
    }
  });
});
