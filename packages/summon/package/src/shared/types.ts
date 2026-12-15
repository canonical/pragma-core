export type PackageType = "tool-ts" | "library" | "css";

/**
 * The UI framework a generated `library` targets.
 *
 * A three-valued select rather than a boolean: `none` is a plain TypeScript
 * library built with `tsc`, `react` adds the JSX toolchain on top of that same
 * build, and `svelte` swaps the entire build/test surface over to
 * `@sveltejs/package`. Only `library` packages carry a framework — see
 * {@link import("../resolveFramework.js").default}.
 */
export type Framework = "none" | "react" | "svelte";

export type PackageManager = "bun" | "npm" | "yarn" | "pnpm";

export interface PackageAnswers {
  /** Full package name (e.g., @canonical/my-package or my-package) */
  name: string;
  /** Package type */
  type: PackageType;
  /** Package description */
  description: string;
  /** UI framework the package targets (`library` packages only) */
  framework: Framework;
  /**
   * Deprecated compatibility answer: `--with-react` was the old way to select
   * React. It is mapped onto `framework` by `resolveAnswers`; new callers use
   * `--framework=react`.
   */
  withReact?: boolean;
  /** Include Storybook setup */
  withStorybook: boolean;
  /** Include CLI binary entry point */
  withCli: boolean;
  /** Emit a .github/PULL_REQUEST_TEMPLATE.md (opt-in; monorepos read only the root template) */
  withPrTemplate: boolean;
  /** Run package manager install after creation */
  runInstall: boolean;
}

export interface MonorepoInfo {
  isMonorepo: boolean;
  version?: string;
}

export interface TemplateContext {
  /** The cascade layer this package's component stylesheets sit in */
  componentLayer: string;
  /** Whether this package must declare that layer itself (a sub-tier package) */
  declaresComponentLayer: boolean;
  /** Package short name (without scope) */
  shortName: string;
  /** Full package name (as entered, e.g., @canonical/my-package) */
  name: string;
  /** Package description */
  description: string;
  /** Package type */
  type: PackageType;
  /** Package version */
  version: string;
  /** License */
  license: string;
  /** Whether this package type needs a build step */
  needsBuild: boolean;
  /** `module` entry point the generated manifest advertises */
  moduleEntry: string;
  /** `types` entry point the manifest advertises, or null for CSS packages */
  typesEntry: string | null;
  /**
   * Version line for the pragma-core packages the generated package depends
   * on: `biome-config`, `webarchitect` and the plain `typescript-config`.
   *
   * Taken from this generator's own version: it ships from the same
   * fixed-version monorepo as those packages, so its version is the published
   * line they exist on. The host repository's version says nothing about them.
   */
  coreVersion: string;
  /**
   * Version line for the pragma-web packages a framework arm depends on:
   * `typescript-config-react`, `typescript-config-svelte`, `svelte-ssr-test`
   * and `storybook-config`. pragma-web releases independently, so this is its
   * own line, not the generator's.
   */
  webVersion: string;
  /** Webarchitect ruleset */
  ruleset: string;
  /** UI framework the package targets, after reconciliation */
  framework: Framework;
  /** Include Storybook */
  withStorybook: boolean;
  /** Include CLI */
  withCli: boolean;
  /** Index signature for EJS compatibility */
  [key: string]: unknown;
}

/** A design-system package a playground can install. */
export type PlaygroundPackage = "ds-global" | "ds-global-form" | "ds-app";

/** The UI framework a playground runs its Storybook on. */
export type PlaygroundFramework = "react" | "svelte";

export interface PlaygroundAnswers {
  /** Directory to create, relative to the working directory */
  playgroundPath: string;
  /** The framework the Storybook and the sample component use */
  framework: PlaygroundFramework;
  /**
   * Design-system packages to install. `ds-global-form` is React only: Svelte
   * has no form package, so it is skipped there.
   */
  packages: PlaygroundPackage[];
  /** Make the playground a git repository (skipped inside an existing one) */
  gitInit: boolean;
  /** Run package manager install after creation */
  runInstall: boolean;
}

/** A tab a desk can start with: one per skill that fills a tab. */
export type DeskTab =
  | "journeys"
  | "domain"
  | "settings"
  | "blocks"
  | "frames"
  | "motion"
  | "signage"
  | "ladder"
  | "studio";

export interface DeskAnswers {
  /** Directory to create, relative to the working directory */
  deskPath: string;
  /** The product's name, shown at the start of the line of tabs */
  name: string;
  /** The tabs to start with, each empty and saying what will fill it; Info is always there */
  tabs: DeskTab[];
  /** Copy an installed or linked @canonical/lit-desk build into the desk. */
  withComponents?: boolean;
}
