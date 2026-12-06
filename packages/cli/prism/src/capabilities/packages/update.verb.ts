/**
 * The `update` verb — move pins: one package's, or, with `--all`, every
 * package's and every configured pack's. The only command that moves a pin.
 * Without a name it moves nothing unless `--all` says so, so a bare `update`
 * cannot overwrite the pins a teammate committed.
 */

import type { Task } from "@canonical/task";
import { BIN_NAME } from "../../constants.js";
import type { VerbSpec } from "../../kernel/spec/index.js";
import { GLOBAL_PARAM } from "./add.verb.js";
import { packagesFormatters } from "./packages.render.js";
import type { PackagesData } from "./types.js";

/** The `update` verb spec. */
export const updateVerb: VerbSpec<
  { name?: string; all?: boolean; global?: boolean },
  PackagesData
> = {
  path: ["update"],
  summary:
    "Move a package's pin, or every pin with --all, to what its source gives now.",
  doc: "The only command that moves a pin. When a build says the lock changed, run `sources update` instead: it builds from the lock and moves nothing.",
  useWhen: "when asked to move a package to its newest revision",
  params: [
    {
      kind: "string",
      name: "name",
      doc: "The package or configured pack whose pin moves.",
      positional: true,
    },
    {
      kind: "boolean",
      name: "all",
      doc: "Move every pin; required when no name is given.",
    },
    GLOBAL_PARAM,
  ],
  output: { formatters: packagesFormatters("update") },
  examples: [
    { cmd: `${BIN_NAME} update my-terms`, note: "move one pin" },
    { cmd: `${BIN_NAME} update --all`, note: "move every pin" },
  ],
  capability: {
    needsStore: false,
    mutates: true,
    needsNetwork: true,
    mcp: {
      expose: false,
      reason:
        "It fetches new revisions of packages; an agent must not fetch untrusted packages on a prompt.",
    },
  },
  run: (params, runtime) =>
    import("./runVerbs.js").then((module) =>
      module.runUpdatePins(params, runtime),
    ) as unknown as Task<PackagesData>,
};
