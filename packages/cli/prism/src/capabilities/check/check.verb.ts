/**
 * The `check` verb spec (noun `check`, self-verb).
 *
 * Checks a project, for its gate: the configuration loads and its packages
 * are found, each package is well formed, what they serve satisfies the
 * contract a Prism site reads, and the shapes they declare find no
 * violation. The report is rendered whatever it says, and the command exits
 * 1 when anything failed (the verdict seam, `Formatters.failed`). `doctor`
 * checks the machine and the installation; this checks the project.
 *
 * It builds its own store from the packages rather than reading the one the
 * project last built, so it needs no `sources update` first: `needsStore` is
 * false. It is withheld from MCP: it takes seconds, may fetch git packages,
 * and is a gate a terminal or CI runs; an agent runs the command. Exposing
 * it would also push a distribution's tool catalogue past its token budget.
 * `run` lazily imports the checks.
 *
 * The distribution may add checks of its own (`Distribution.checks`), each a
 * verb beneath this one (`check <name> <path...>`) that reads files in the
 * workspace, reports in the same shape and is offered over MCP.
 */

import { BIN_NAME } from "../../constants.js";
import { installedDistribution } from "../../kernel/distribution/index.js";
import { asVerb } from "../../kernel/spec/asVerb.js";
import type { CapabilityModule, VerbSpec } from "../../kernel/spec/index.js";
import assertCheckDeclarations from "./assertCheckDeclarations.js";
import { checkFormatters } from "./check.render.js";
import createCheckVerb from "./createCheckVerb.js";
import type { CheckData } from "./types.js";

const checkVerb: VerbSpec<Record<string, unknown>, CheckData> = {
  path: ["check"],
  summary:
    "Check that this project's packages load, parse and serve the site contract.",
  doc: "Runs four checks in order and reports each, exiting with a failure when any fails, so a project can run it in its gate. First, the configuration loads and every package it names is found. Second, each package is well formed: every Turtle file parses, and its data uses only classes and properties some package defines. Third, the packages are built into a store the way a sources update builds one, and the schema it serves satisfies the contract a Prism site reads: every type and field the contract names is there, and every contract field, slots included, answers for one thing of each class. Fourth, where the packages declare SHACL shapes, the validation report is counted by severity: a violation fails, a warning is reported. A parse error names its package, file and line; a shape result names the thing and the property, since the store does not record which file a statement came from. Later checks are skipped when an earlier one leaves nothing to check.",
  useWhen: "when asked if a project works",
  category: "diagnostic",
  params: [],
  output: { formatters: checkFormatters },
  examples: [
    { cmd: `${BIN_NAME} check` },
    {
      cmd: `${BIN_NAME} check --format json`,
      note: "every finding, machine-readable",
    },
  ],
  capability: {
    needsStore: false,
    mutates: false,
    needsNetwork: true,
    mcp: {
      expose: false,
      reason: "a project's gate, run from a terminal or CI",
    },
  },
  run: (_params, runtime) =>
    import("./runCheck.js").then((m) => m.runCheck(runtime)),
};

const { checks = [], configFile } = installedDistribution();
assertCheckDeclarations(checks, configFile);

/** The `check` capability module: `check`, then each declared check. */
export const checkModule: CapabilityModule = {
  name: "check",
  verbs: [
    asVerb(checkVerb),
    ...checks.map((declaration) => asVerb(createCheckVerb(declaration))),
  ],
};
