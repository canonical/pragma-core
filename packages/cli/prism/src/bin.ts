#!/usr/bin/env node
/**
 * CLI entry point for the bare `prism`: hands its distribution to the program.
 *
 * A distribution built on prism ships an entry like this one that hands over
 * its own data instead (`run` from `@canonical/prism-cli/run`).
 */

import { distribution } from "../prism.conf.js";
import { run } from "./run.js";

await run(distribution);
