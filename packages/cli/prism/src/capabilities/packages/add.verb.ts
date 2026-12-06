/**
 * The `add` verb — bring a package of definitions, data and skills into the
 * project (or, with `--global`, the global set), pin it in the lock, and
 * rebuild. No registry: a path, a git URL or an npm name.
 */

import type { Task } from "@canonical/task";
import { BIN_NAME } from "../../constants.js";
import type { VerbSpec } from "../../kernel/spec/index.js";
import { packagesFormatters } from "./packages.render.js";
import type { PackagesData } from "./types.js";

/** The `add` params. */
export interface AddParams {
  source: string;
  tag?: string;
  branch?: string;
  rev?: string;
  subpath?: string;
  global?: boolean;
}

/** The `--global` param `add`, `remove` and `update` share. */
export const GLOBAL_PARAM = {
  kind: "boolean",
  name: "global",
  doc: "Change the packages used outside any project instead of this project's.",
} as const;

/** The `add` verb spec. */
export const addVerb: VerbSpec<AddParams, PackagesData> = {
  path: ["add"],
  summary: "Add a package from a path, a git URL or npm, and pin it.",
  doc: "Reads the package's prism.json, pins it in the lock (a commit, an npm version and checksum, or a content hash), checks its dependencies and rebuilds. A package brings definitions, data and skills only; nothing in it is run. Sources: a folder path, a git URL (https://, ssh://, file://), or npm:<name>[@<range>].",
  useWhen:
    "when asked to add a package of definitions, data or skills to the graph",
  example: { source: "./packages/my-terms" },
  params: [
    {
      kind: "string",
      name: "source",
      doc: "A folder path, a git URL, or npm:<name>[@<version or range>].",
      required: true,
      positional: true,
      complete: { kind: "files" },
    },
    { kind: "string", name: "tag", doc: "Git: the tag to pin." },
    { kind: "string", name: "branch", doc: "Git: the branch to follow." },
    { kind: "string", name: "rev", doc: "Git: the full commit to pin." },
    {
      kind: "string",
      name: "subpath",
      doc: "Git: the package's folder in the repository.",
    },
    GLOBAL_PARAM,
  ],
  output: { formatters: packagesFormatters("add") },
  examples: [
    {
      cmd: `${BIN_NAME} add ./packages/my-terms`,
      note: "a folder in this project",
    },
    {
      cmd: `${BIN_NAME} add https://github.com/org/terms.git --tag v1.2.0 --subpath packages/terms`,
      note: "a package inside a repository, pinned to a tag",
    },
    {
      cmd: `${BIN_NAME} add npm:@org/terms@^1.2.0`,
      note: "from npm, no scripts run",
    },
  ],
  capability: {
    needsStore: false,
    mutates: true,
    needsNetwork: true,
    mcp: {
      expose: true,
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
  },
  // `Promise<Task<R>>` through the `Task<R>` arm — see `sources update`.
  run: (params, runtime) =>
    import("./runVerbs.js").then((module) =>
      module.runAdd(params, runtime),
    ) as unknown as Task<PackagesData>,
};
