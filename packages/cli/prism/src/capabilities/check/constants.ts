/**
 * The bounds every declared check runs within. A file over `fileBytes` is
 * reported and not read; reading stops at `totalBytes`, at `files` files
 * read, at `entries` folder entries looked at, and below `depth` folders. The
 * checker runs in a worker thread whose heap is capped at `memoryMb`, and is
 * stopped at `deadline` milliseconds, so a check that blocks or allocates
 * without end fails instead of holding the command line or the MCP server.
 * At most `findings` findings are kept, the rest counted as they arrive, and
 * a message is cut at `messageLength` characters.
 */
export const CHECK_BOUNDS = {
  fileBytes: 1024 * 1024,
  totalBytes: 16 * 1024 * 1024,
  files: 1000,
  entries: 10_000,
  depth: 32,
  findings: 100,
  messageLength: 1000,
  memoryMb: 256,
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
  /** A named folder holds no file with a declared ending. */
  noFiles: "path.no-files",
  /** A bound on files, bytes or folder entries stopped the reading. */
  limit: "path.limit",
  /** The check ran past its deadline and was stopped. */
  deadline: "check.deadline",
  /** The checker ran out of its heap and was stopped. */
  memory: "check.memory",
  /** The checker threw on a file. */
  error: "check.error",
  /** The checker returned something that is not a list of findings. */
  malformed: "check.malformed",
} as const;

/** A check's name: lowercase words joined by hyphens. */
export const CHECK_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** Names a declared check may not take: `check` itself. */
export const RESERVED_CHECK_NAMES: readonly string[] = ["check"];

/** The longest MCP tool name; a check's tool is `check_<name>`. */
export const MAX_TOOL_NAME = 64;

/** A package name a checker module may be (the npm rule, one optional scope). */
export const PACKAGE_NAME =
  /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

/** The export a checker is named by: a JavaScript identifier. */
export const EXPORT_NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
