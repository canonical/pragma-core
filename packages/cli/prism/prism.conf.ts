/**
 * The bare `prism` distribution — the command line over a knowledge graph with
 * no domain of its own: no packs, no nouns, no snapshot, no skills.
 *
 * `distribution` is what `src/bin.ts` hands to the program. A project gives a
 * bare `prism` its graph through its own config (`prism.config.ts`, the packs
 * it declares) and `prism sources update`; a distribution built on prism
 * declares its packs, nouns and snapshot in a file like this one and ships its
 * own entry.
 *
 * INERT DATA: the entry imports it statically, so anything that ran at this
 * module's load would run on `--help`, `__complete` and `--version`.
 */

import pkg from "./package.json" with { type: "json" };
import type {
  Distribution,
  DistributionConfig,
} from "./src/kernel/distribution/types.js";

const config = {
  name: "prism",
  help: "Explore a knowledge graph",
  colophon: {
    markdown:
      "prism is one command line and one MCP server projected from a single grammar, over whatever graph its packs declare.",
  },
  issuesUrl: "https://github.com/canonical/pragma-core/issues",
  packs: [],
  prefixes: {},
  channel: "normal",
  detail: "standard",
  // The ceiling on its MCP tool catalogue: 22 tools measured at about 3,135
  // estimated tokens, plus about a tenth.
  catalogueBudget: 3500,
} satisfies DistributionConfig;

export default config;

/** Everything the bare command line is built from. */
export const distribution: Distribution = {
  config,
  configFile: "prism.conf.ts",
  package: {
    name: pkg.name,
    version: pkg.version,
    engines: pkg.engines,
    url: import.meta.url,
  },
};
