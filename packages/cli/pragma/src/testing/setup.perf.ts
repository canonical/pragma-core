/**
 * The perf suite's setup: pragma installs itself, then prism's XDG isolation.
 * Imported here so they share the tests' copy of the program (see
 * `setup.ts`).
 */

import "../../scripts/installDistribution.js";
import "@canonical/prism-cli/testing/setup/xdg";
