/**
 * Install this distribution for code that imports the program's modules
 * directly instead of going through the entry file: the build scripts, and
 * every test file (the first of `vitest.config.ts`'s `setupFiles`).
 *
 * Imported for its effect, and FIRST: modules that project identity at load
 * read the installed distribution, and a module's imports are evaluated in the
 * order they are written, so this one runs before any of them. A test that runs
 * the kernel as another distribution installs its own at its top level, before
 * it imports any module that reads identity.
 */

import { installDistribution } from "../../prism/src/kernel/distribution/registry.js";
import { distribution } from "../pragma.conf.js";

installDistribution(distribution);
