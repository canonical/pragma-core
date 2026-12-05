/**
 * The `create` capability barrel — component / package / application / page scaffolds.
 *
 * Importing this pulls only the verb specs (params derived from the committed
 * projection), the mount, and the formatters; every generator load and the
 * summon-core runtime stay behind the lazy `run` dispatch, so the command
 * tree builds without touching summon-core.
 */

import { asVerb } from "../../kernel/spec/asVerb.js";
import type { CapabilityModule } from "../../kernel/spec/index.js";
import { createCliProjection } from "./cliProjection.js";
import { createVerbs } from "./create.verb.js";
import { FRAMEWORK_FLAG_ERROR } from "./messages.js";

/** The `create` capability module. */
export const createModule: CapabilityModule = {
  name: "create",
  verbs: Object.values(createVerbs).map(asVerb),
  cliProjection: createCliProjection(),
  help: {
    group: "Generate code",
    summary: "Scaffold components, packages, and apps",
  },
  // `create component --framework` (R1) — scoped to the ONE command that ever
  // had the flag, so `create package --framework …` keeps its honest
  // unknown-option error instead of a migration message about a grammar it
  // never spoke — and to the pre-terminator span: after `--` the spelling is
  // an operand, not the retired flag, so the real parse error stands.
  retiredSyntax: (positionals, scanned) =>
    positionals[0] === "create" &&
    positionals[1] === "component" &&
    scanned.some(
      (arg) => arg === "--framework" || arg.startsWith("--framework="),
    )
      ? FRAMEWORK_FLAG_ERROR
      : undefined,
};
