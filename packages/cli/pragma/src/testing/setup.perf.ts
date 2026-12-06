/**
 * The perf suite's setup: pragma installs itself, then prism's XDG isolation.
 * Imported here so they resolve through the `source` condition (see
 * `setup.ts`).
 */

import "../../scripts/installDistribution.js";
import "@canonical/prism-cli/testing/setup/xdg";
