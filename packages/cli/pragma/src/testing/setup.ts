/**
 * The suite's one setup file. pragma installs itself first, then registers
 * prism's test setups. They are imported here, not listed in
 * `vitest.config.ts`, so they resolve through the `source` condition like
 * every test does and share one copy of the program with the tests.
 */

import "../../scripts/installDistribution.js";
import "@canonical/prism-cli/testing/setup/xdg";
import "@canonical/prism-cli/testing/setup/calls";
import "@canonical/prism-cli/testing/setup/offline-registry";
