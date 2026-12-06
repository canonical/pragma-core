/**
 * The bounds every declared check runs within. A file over `fileBytes` is
 * reported and not read; reading stops at `totalBytes`, at `files` files
 * read, at `entries` folder entries looked at, and below `depth` folders; at
 * most `findings` findings are listed, with the number left out; and a check
 * still running after `deadline` milliseconds answers a failure.
 */
export const CHECK_BOUNDS = {
  fileBytes: 1024 * 1024,
  totalBytes: 16 * 1024 * 1024,
  files: 1000,
  entries: 10_000,
  depth: 32,
  findings: 100,
  deadline: 30_000,
} as const;

/** The ids of the rules the kernel itself reports under a declared check. */
export const CHECK_RULES = {
  /** A file or folder found under a named folder cannot be opened or read. */
  unreadable: "path.unreadable",
  /** A file found is not a regular file (a pipe, a device, a socket). */
  notRegular: "path.not-regular",
  /** A file resolves outside the workspace, through a link or a swapped folder. */
  outside: "path.outside",
  /** A file is larger than the bound. */
  tooLarge: "path.too-large",
  /** A folder sits deeper than the bound. */
  tooDeep: "path.too-deep",
  /** A bound on files, bytes or folder entries stopped the reading. */
  limit: "path.limit",
  /** The check ran past its deadline. */
  deadline: "check.deadline",
  /** The checker returned something that is not a list of findings. */
  malformed: "check.malformed",
} as const;

/** A check's name: lowercase words joined by hyphens. */
export const CHECK_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** Names a declared check may not take: `check` itself. */
export const RESERVED_CHECK_NAMES: readonly string[] = ["check"];
