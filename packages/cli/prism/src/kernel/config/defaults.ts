/**
 * Built-in configuration defaults — the validated distribution config.
 *
 * The lowest config layer is the installed distribution's own config, handed
 * over in memory by its entry file (no fs read — `evaluateProjectConfig`
 * stats/imports from disk, which is right for a consumer's config and wrong for
 * the distribution's own) and validated through the same `parseRawConfig` as
 * every other layer, quoting the file the distribution authored it in. Statically imported by `readConfig` (itself dynamic-imported,
 * off the `--help`/`__complete` fast path) and by its own test, so the eager
 * validation and the zod import here add nothing to the storeless surfaces —
 * the lazy.test.ts module-graph probe covers that boundary.
 */

import { installedDistribution } from "../distribution/registry.js";
import { parseRawConfig } from "./schema.js";

const { config, configFile } = installedDistribution();

// The distribution's generators are its declaration, not a layer field, so
// they are not validated as one (a layer declaring them is refused).
const { generators: _generators, ...layer } = config;

export default parseRawConfig(layer, configFile);
