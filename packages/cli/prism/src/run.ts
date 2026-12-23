/**
 * Run the command line as a distribution.
 *
 * The one door an entry file goes through: it hands over its data, and the
 * program loads after it. The program is imported dynamically so that every
 * module reading identity at load — `constants.ts` first — sees this
 * distribution, and the entry's own static imports stay inert data.
 */

import { installDistribution } from "./kernel/distribution/registry.js";

export { installDistribution };

import type { Distribution } from "./kernel/distribution/types.js";

/**
 * Install `distribution`, then run the program for `process.argv`.
 *
 * @param distribution - The data the command line is built from.
 * @note Impure — installs module state, then runs the whole program.
 */
export async function run(distribution: Distribution): Promise<void> {
  installDistribution(distribution);
  const { main } = await import("./main.js");
  await main();
}
