#!/usr/bin/env node
/**
 * CLI entry point for `pragma`: hands this distribution's data to the program.
 *
 * The distribution is inert data (`pragma.conf.ts`); the program loads behind
 * `run`, after the distribution is installed.
 */

import { distribution } from "../pragma.conf.js";
import { run } from "./run.js";

await run(distribution);
