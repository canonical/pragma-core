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
  summary: "Move pins to what their sources give now, and rebuild.",
  doc: "The only command that moves a pin; `sources update` builds from the lock.",
  useWhen: "when asked to update packages, or a build says the lock changed",
  params: [
    {
      kind: "string",
      name: "name",
      doc: "Package or pack; all when omitted.",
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
