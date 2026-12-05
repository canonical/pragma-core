/**
 * The distribution the machinery's tests run as: installed before every test
 * file (`setupDistribution.ts`) and by the test entry spawned processes run
 * (`entry.ts`).
 */

export { distribution as testDistribution } from "../../../pragma/pragma.conf.js";
