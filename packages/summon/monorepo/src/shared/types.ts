export interface MonorepoAnswers {
  /** Monorepo name (e.g., "my-monorepo") */
  name: string;
  /** Monorepo description */
  description: string;
  /** Root license */
  license: "LGPL-3.0" | "GPL-3.0";
  /** Shared TypeScript config package */
  typescriptConfig: string;
  /** GitHub repository URL */
  repository: string;
  /** Bun version pinned in `.bun-version` */
  bunVersion: string;
  /** Run bun install after creation */
  runInstall: boolean;
  /** Initialize git repository */
  initGit: boolean;
}

export interface TemplateContext {
  /** Monorepo name */
  name: string;
  /** Monorepo description */
  description: string;
  /** License */
  license: string;
  /** TypeScript config package to extend */
  typescriptConfig: string;
  /** Author object as JSON string */
  author: string;
  /** Repository URL */
  repository: string;
  /** Bun version written to `.bun-version` */
  bunVersion: string;
  /** Version line for the @canonical/* config dependencies */
  canonicalVersion: string;
  /** The pinned `uses:` value of every action the workflows call, by camel-case name */
  actions: Record<string, string>;
  /** Index signature for EJS compatibility */
  [key: string]: unknown;
}

/** An action repository pinned to one commit. */
export interface ActionPin {
  /** The `owner/name` of the repository that holds the action. */
  readonly repository: string;
  /** The full commit SHA the action runs at. */
  readonly sha: string;
  /** The tag of that commit, written beside the SHA for readers and Renovate. */
  readonly tag: string;
}
