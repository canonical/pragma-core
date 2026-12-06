/**
 * The `init` verb — start a local package: a `prism.json` and its three
 * folders.
 */

import type { Task } from "@canonical/task";
import { BIN_NAME } from "../../constants.js";
import type { VerbSpec } from "../../kernel/spec/index.js";
import { initFormatters } from "./packages.render.js";
import type { InitData } from "./types.js";

/** The `init` verb spec. */
export const initVerb: VerbSpec<{ dir?: string; name?: string }, InitData> = {
  path: ["init"],
  summary: "Start a package of definitions, data and skills in a folder.",
  doc: "Writes prism.json and the definitions/, data/ and skills/ folders. Refuses a folder that already has a prism.json.",
  useWhen: "when asked to create a package to extend the graph with",
  params: [
    {
      kind: "string",
      name: "dir",
      doc: "The folder; the working directory when omitted.",
      positional: true,
      complete: { kind: "files" },
    },
    {
      kind: "string",
      name: "name",
      doc: "The package name; the folder's name when omitted.",
    },
  ],
  output: { formatters: initFormatters },
  examples: [{ cmd: `${BIN_NAME} init packages/my-terms --name my-terms` }],
  capability: {
    needsStore: false,
    mutates: true,
    needsNetwork: false,
    mcp: {
      expose: false,
      reason:
        "It only writes a manifest and three empty folders, which an agent writes directly.",
    },
  },
  run: (params, runtime) =>
    import("./runVerbs.js").then((module) =>
      module.runInit(params, runtime),
    ) as unknown as Task<InitData>,
};
