#!/usr/bin/env node

/**
 * CLI entry point for `pragma`: hands this distribution's data to the program.
 *
 * The distribution is inert data (`pragma.conf.ts`); the program loads behind
 * `run`, after the distribution is installed.
 */

import { run } from "@canonical/prism-cli/run";
import { distribution } from "../pragma.conf.js";

await run(distribution);
