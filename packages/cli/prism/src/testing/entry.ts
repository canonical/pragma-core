/**
 * The entry spawned processes run in source mode (`helpers/runCli.ts`): the
 * program, run as the test distribution.
 */

import { run } from "../run.js";
import { testDistribution } from "./distribution.js";

await run(testDistribution);
