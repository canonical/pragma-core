/**
 * The GitHub Actions the generated workflows use.
 *
 * Every action is pinned by its full commit SHA, with the tag of that commit
 * beside it, and every pin is written here once: the workflow templates read
 * the `uses:` values from {@link actionRefs} and never spell a SHA
 * themselves. Renovate in a generated repository bumps the pins it finds in
 * that repository's workflows; Renovate in this repository bumps the pins
 * below.
 */

/** An action repository pinned to one commit. */
export interface ActionPin {
  /** The `owner/name` of the repository that holds the action. */
  readonly repository: string;
  /** The full commit SHA the action runs at. */
  readonly sha: string;
  /** The tag of that commit, written beside the SHA for readers and Renovate. */
  readonly tag: string;
}

/**
 * The pragma-core release whose shared CI actions
 * (`canonical/pragma-core/ci/actions/<name>`) generated repositories run.
 * Every shared action is pinned to this one commit, so a bump moves them all
 * together.
 */
export const PRAGMA_CORE_CI: ActionPin = {
  repository: "canonical/pragma-core",
  sha: "120057ec41131cd437cd5a99c0d774eb2068e341",
  tag: "v0.51.0",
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
    tag: "v7",
  },
  setupNode: {
    repository: "actions/setup-node",
    sha: "949feb2413d6458794dcd2491c4babbbce0c15c1",
    tag: "v7.1.0",
  },
  setupBun: {
    repository: "oven-sh/setup-bun",
    sha: "0c5077e51419868618aeaa5fe8019c62421857d6",
    tag: "v2",
  },
  semanticPullRequest: {
    repository: "amannn/action-semantic-pull-request",
    sha: "66e72920af32222769c386d81f89656ebcb6d6d5",
    tag: "v6",
  },
} as const satisfies Record<string, ActionPin>;

/**
 * The value of a `uses:` line: the action at its pinned commit, with the tag
 * as a trailing comment.
 */
export function usesRef(pin: ActionPin, actionPath?: string): string {
  const action = actionPath
    ? `${pin.repository}/${actionPath}`
    : pin.repository;
  return `${action}@${pin.sha} # ${pin.tag}`;
}

const camelCase = (kebab: string): string =>
  kebab.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/**
 * The `uses:` value of every action the templates call, keyed by name in
 * camel case: `setupEnv` for pragma-core's `setup-env`, `checkout` for
 * `actions/checkout`.
 */
export function actionRefs(): Record<string, string> {
  const refs: Record<string, string> = {};
  for (const name of SHARED_ACTIONS) {
    refs[camelCase(name)] = usesRef(PRAGMA_CORE_CI, `ci/actions/${name}`);
  }
  for (const [name, pin] of Object.entries(THIRD_PARTY_ACTIONS)) {
    refs[name] = usesRef(pin);
  }
  return refs;
}
