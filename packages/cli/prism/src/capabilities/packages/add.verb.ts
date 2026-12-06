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
  doc: "Use the global set, not this project's.",
} as const;

/** The `add` verb spec. */
export const addVerb: VerbSpec<AddParams, PackagesData> = {
  path: ["add"],
  summary: "Add a package from a path, a git URL or npm, and pin it.",
  doc: "Pins it in the lock and rebuilds. Nothing in a package runs.",
  useWhen: "when asked to add a package to the graph",
  example: { source: "./packages/my-terms" },
  params: [
    {
      kind: "string",
      name: "source",
      doc: "Folder, git URL, or npm:<name>[@<range>].",
      required: true,
      positional: true,
      complete: { kind: "files" },
    },
    { kind: "string", name: "tag", doc: "Git tag." },
    { kind: "string", name: "branch", doc: "Git branch." },
    { kind: "string", name: "rev", doc: "Git commit." },
    {
      kind: "string",
      name: "subpath",
      doc: "Folder in the repository.",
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
      expose: false,
      reason:
        "It fetches from a source a person names; an agent must not fetch untrusted packages on a prompt.",
    },
  },
  // `Promise<Task<R>>` through the `Task<R>` arm — see `sources update`.
  run: (params, runtime) =>
    import("./runVerbs.js").then((module) =>
      module.runAdd(params, runtime),
    ) as unknown as Task<PackagesData>,
};
