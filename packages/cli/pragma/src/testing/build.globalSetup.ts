/**
 * Emits this package's `dist/` (and prism's, which it runs on) once if missing
 * or stale, before the suites that spawn the shipped entry.
 */

import { fileURLToPath } from "node:url";
import { buildPackageDist } from "@canonical/prism-cli/testing/global-setup/build";

export default function setup(): void {
  buildPackageDist(
    fileURLToPath(new URL("../../", import.meta.url)),
    "pragma.conf.ts",
  );
}
