/**
 * The `update` verb — move pins: one package's, or every package's and every
 * configured pack's. The only command that moves a pin.
 */

import type { Task } from "@canonical/task";
import { BIN_NAME } from "../../constants.js";
import type { VerbSpec } from "../../kernel/spec/index.js";
import { GLOBAL_PARAM } from "./add.verb.js";
import { packagesFormatters } from "./packages.render.js";
import type { PackagesData } from "./types.js";

/** The `update` verb spec. */
export const updateVerb: VerbSpec<
  { name?: string; global?: boolean },
  PackagesData
> = {
  path: ["update"],
  summary:
    "Move the pins in the lock to what their sources give now, and rebuild.",
  doc: "Re-reads each source as written (a branch's tip, a tag, an npm range, a folder's content) and pins the result. With a name, moves that pin only. `sources update` builds from the lock and moves nothing.",
  useWhen:
    "when asked to update added packages, or when a build says the lock is out of date",
  params: [
    {
      kind: "string",
      name: "name",
      doc: "The package or configured pack to update; all when omitted.",
      positional: true,
    },
    GLOBAL_PARAM,
  ],
  output: { formatters: packagesFormatters("update") },
  examples: [
    { cmd: `${BIN_NAME} update`, note: "move every pin" },
    { cmd: `${BIN_NAME} update my-terms`, note: "move one pin" },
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
  run: (params, runtime) =>
    import("./runVerbs.js").then((module) =>
      module.runUpdatePins(params, runtime),
    ) as unknown as Task<PackagesData>,
};
