/**
 * The embed's build-environment source decisions, shared between the bundler
 * (`scripts/bundle.ts`) and the release parity gate
 * (the sibling `check-pack-parity.ts`).
 *
 * Extracted rather than duplicated: the gate judges the committed embed
 * against `pragma.conf.ts`, and a pack the bundler deliberately resolves from
 * somewhere other than its declared source (an npm tarball, this repository
 * itself) must be judged against THAT decision, not the declaration alone.
 * Two copies of this table would let the bundler and the gate disagree about
 * which provenance is legitimate — the exact disagreement the gate exists to
 * make impossible.
 */

import type { PackDeclaration } from "@canonical/prism-cli/build";

/**
 * Build-environment source overrides: a declared pack whose source is not
 * reachable from the machine that compiles the embed.
 *
 * `@canonical/anatomy-dsl` is unreachable here; the published npm package ships
 * the SAME `definitions/ontology.ttl` + `definitions/shapes.ttl`. The override
 * resolves it from `node_modules` (a dependency, since `check anatomy` runs
 * its checker) and the manifest's `sourceRef` records `npm:<version>` rather
 * than `git:<sha>`, so the artifact never claims a provenance it does not have. `pragma.conf.ts` keeps its git
 * source, which is the correct ref for real users — a published package carries
 * no `node_modules`. Delete the entry once the remote is reachable from the
 * build.
 */
export const SOURCE_OVERRIDES: Readonly<Record<string, PackDeclaration>> = {
  "@canonical/anatomy-dsl": { name: "@canonical/anatomy-dsl" }, // no `source` ⇒ npm
  // Same reason, plus one of its own: the git source declares a SUBDIRECTORY
  // (`#main:packages/token-ontology`), and the npm tarball ships `definitions/`
  // and `data/` at its own root — so the override is also what makes the two
  // paths agree on where the package starts.
  "@canonical/token-ontology": { name: "@canonical/token-ontology" },
  // Workspace members of pragma-core, linked into node_modules, so the bundler reads them there
  // rather than cloning.
  "@canonical/design-system": { name: "@canonical/design-system" },
  "@canonical/code-standards": { name: "@canonical/code-standards" },
  "@canonical/product-design": { name: "@canonical/product-design" },
};

/**
 * The pack this repository IS — none, in pragma-core. The implementation graph is collected in
 * pragma-web, so it resolves from its declared git source like every other pack. The note below
 * is what this was in `pragma`, kept for the decision it records.
 *
 *
 * `@canonical/ds-implementations` is COLLECTED FROM this monorepo into the root
 * `data/` directory, and `pragma.conf.ts` declares it as a git ref on `#main` —
 * the correct source for a real user, and the wrong one for the bundler at
 * release time. The version job regenerates that data with the new version and
 * its `versionedLink`s and THEN bundles, all BEFORE `git-commit.sh` makes the
 * commit and tag, so a clone of `#main` would embed the PREVIOUS release's
 * implementation graph into the artifact tagged for this one. The self-pack
 * therefore reads the working tree, which is exactly the tree that becomes the
 * tag, and records `self:v<version>` as its provenance.
 */
export const SELF_PACK = "";
