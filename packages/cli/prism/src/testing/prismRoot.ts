/**
 * prism's package root, for the test support that names files in it — the
 * same from its source and from its emitted copy under `dist/`.
 */

import { packageRootOf } from "../kernel/distribution/packageRoot.js";

export const PRISM_ROOT: string = (() => {
  const root = packageRootOf(import.meta.url, "@canonical/prism-cli");
  if (root === undefined) {
    throw new Error("prism's package root was not found");
  }
  return root;
})();
