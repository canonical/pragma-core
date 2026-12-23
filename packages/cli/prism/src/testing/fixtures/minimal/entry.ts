/**
 * The program run as a distribution that declares only what is required — no
 * packs, prefixes, vocabulary, orientation, wording, snapshot, skills, editor
 * extension or generators. Spawned by `bareDistribution.test.ts`.
 */

import { run } from "../../../run.js";

await run({
  config: {
    name: "bare",
    help: "Explore a graph",
    issuesUrl: "https://example.invalid/bare/issues",
    catalogueBudget: 3500,
  },
  configFile: "bare.conf.ts",
  package: {
    name: "@example/bare-cli",
    version: "1.0.0",
    engines: { node: ">=24" },
    url: import.meta.url,
  },
});
