import type { ActionPin } from "./types.js";

/**
 * The GitHub Actions the generated workflows use.
 *
 * Every action is pinned by its full commit SHA, with the tag of that commit
 * beside it, and every pin is written here once: the workflow templates read
 * the `uses:` values from `buildActionRefs` and never spell a SHA
 * themselves. Renovate in a generated repository bumps the pins it finds in
 * that repository's workflows; Renovate in this repository bumps the pins
 * below.
 */

/**
 * The pragma-core release whose shared CI actions
 * (`canonical/pragma-core/ci/actions/<name>`) generated repositories run.
 * Every shared action is pinned to this one commit, so a bump moves them all
 * together.
 */
export const PRAGMA_CORE_CI: ActionPin = {
  repository: "canonical/pragma-core",
  sha: "cd14ae5d7c5a0b4e25624d39d09f6ee2d051ba59",
  tag: "v0.50.0",
};

/** The pragma-core shared actions the generated workflows call. */
export const SHARED_ACTIONS = [
  "setup-env",
  "save-nx-cache",
  "setup-git",
  "bump-versions",
  "publish-packages",
  "create-release",
  "apply-type-label",
  "compute-title-scopes",
] as const;

/** The third-party actions the generated workflows call directly. */
export const THIRD_PARTY_ACTIONS = {
  checkout: {
    repository: "actions/checkout",
    sha: "3d3c42e5aac5ba805825da76410c181273ba90b1",
    tag: "v7.0.1",
  },
  setupNode: {
    repository: "actions/setup-node",
    sha: "949feb2413d6458794dcd2491c4babbbce0c15c1",
    tag: "v7.1.0",
  },
  setupBun: {
    repository: "oven-sh/setup-bun",
    sha: "0c5077e51419868618aeaa5fe8019c62421857d6",
    tag: "v2.2.0",
  },
  semanticPullRequest: {
    repository: "amannn/action-semantic-pull-request",
    sha: "66e72920af32222769c386d81f89656ebcb6d6d5",
    tag: "v6.1.4",
  },
} as const satisfies Record<string, ActionPin>;
