/**
 * Per-file test setup: install the test distribution before any test module
 * loads.
 *
 * Modules that project identity at load read the installed distribution, and
 * a module's imports are evaluated in the order they are written, so this file
 * is the first of `vitest.config.ts`'s `setupFiles`. A test that runs the
 * kernel as another distribution installs its own at its top level, before it
 * imports any module that reads identity.
 */

import { installDistribution } from "../kernel/distribution/registry.js";
import { testDistribution } from "./distribution.js";

installDistribution(testDistribution);
