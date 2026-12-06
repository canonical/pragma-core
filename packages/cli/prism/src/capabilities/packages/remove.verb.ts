/**
 * The `remove` verb — drop an added package from the lock and rebuild.
 */

import type { Task } from "@canonical/task";
import { BIN_NAME } from "../../constants.js";
import type { VerbSpec } from "../../kernel/spec/index.js";
import { GLOBAL_PARAM } from "./add.verb.js";
import { packagesFormatters } from "./packages.render.js";
import type { PackagesData } from "./types.js";

/** The `remove` verb spec. */
export const removeVerb: VerbSpec<
  { name: string; global?: boolean },
  PackagesData
> = {
  path: ["remove"],
  summary: "Remove an added package and rebuild.",
  doc: "Drops the package from the lock and rebuilds. Refuses while another added package depends on it.",
  useWhen: "when asked to remove a package that was added",
  example: { name: "my-terms" },
  params: [
    {
      kind: "string",
      name: "name",
      doc: "The package's name, as its prism.json gives it.",
      required: true,
      positional: true,
    },
    GLOBAL_PARAM,
  ],
  output: { formatters: packagesFormatters("remove") },
  examples: [{ cmd: `${BIN_NAME} remove my-terms` }],
  capability: {
    needsStore: false,
    mutates: true,
    needsNetwork: true,
    destructive: true,
    mcp: {
      expose: true,
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
  },
  run: (params, runtime) =>
    import("./runVerbs.js").then((module) =>
      module.runRemove(params, runtime),
    ) as unknown as Task<PackagesData>,
};
