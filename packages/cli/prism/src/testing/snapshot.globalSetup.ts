/**
 * Builds the example distribution's graph snapshot and generator projection
 * once per run, before any
 * worker starts, and names its directory on the environment the workers
 * inherit (`fixtures/example/snapshot.ts` reads it back).
 *
 * The recipe graph, built through the same `buildPack` a distribution's bundle
 * script uses, into the run's temp root (`tempRoot.globalSetup.ts`, which runs
 * first). The pack cache it builds through is a throwaway directory of its own.
 */

import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { projectGeneratorSurface } from "../build/generatorSurface.js";
import { installDistribution } from "../kernel/distribution/registry.js";
import { testDistribution } from "./distribution.js";
import { BAKERY_TTL } from "./fixtures/example/bakery.js";
import {
  exampleGenerators,
  GENERATOR_SURFACE_FILE,
  loadExampleGenerators,
} from "./fixtures/example/generators.js";
import { MENU_TTL } from "./fixtures/example/menus.js";
import { SNAPSHOT_DIR_ENV } from "./fixtures/example/snapshot.js";
import { RECIPE_PREFIXES, RECIPE_TTL } from "./fixtures/packs/recipe.js";
import { TEMP_ROOT_ENV } from "./tempRoot.globalSetup.js";

export default async function setup(): Promise<void> {
  const root = process.env[TEMP_ROOT_ENV];
  if (root === undefined) {
    throw new Error(
      `snapshot globalSetup: ${TEMP_ROOT_ENV} is unset — register tempRoot.globalSetup.ts first.`,
    );
  }
  const cacheHome = process.env.XDG_CACHE_HOME;
  process.env.XDG_CACHE_HOME = mkdtempSync(join(root, "snapshot-cache-"));
  installDistribution(testDistribution);
  const [{ buildPack }, { VERSION }] = await Promise.all([
    import("../kernel/runtime/graphpack/build.js"),
    import("../constants.js"),
  ]);
  const built = await buildPack(
    [
      { path: "recipes.ttl", content: RECIPE_TTL },
      { path: "menus.ttl", content: MENU_TTL },
      { path: "bakery.ttl", content: BAKERY_TTL },
    ],
    {
      name: testDistribution.config.name,
      version: VERSION,
      sourceRef:
        "@example/recipes@git:0000000000000000000000000000000000000000",
      prefixes: RECIPE_PREFIXES,
    },
  );
  const dir = join(root, "example-snapshot");
  mkdirSync(dir, { recursive: true });
  cpSync(built.dir, dir, { recursive: true });
  // The projection of the generators the example's `create` binds, as a
  // distribution's build would commit it.
  writeFileSync(
    join(dir, GENERATOR_SURFACE_FILE),
    JSON.stringify(
      projectGeneratorSurface(
        exampleGenerators.bindings.flatMap((binding) => binding.paths),
        await loadExampleGenerators(),
      ),
    ),
  );
  process.env[SNAPSHOT_DIR_ENV] = dir;
  if (cacheHome === undefined) delete process.env.XDG_CACHE_HOME;
  else process.env.XDG_CACHE_HOME = cacheHome;
}
