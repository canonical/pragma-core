/**
 * The `create` capability barrel — scaffolds from the summon generators the
 * distribution declares (`DistributionConfig.generators`).
 *
 * Importing this pulls only the verb specs (params derived from the
 * distribution's build-time projection), the mount, and the formatters; every
 * generator load and the summon-core runtime stay behind the lazy `run`
 * dispatch, so the command tree builds without touching summon-core.
 */

import { BIN_NAME } from "../../constants.js";
import { installedDistribution } from "../../kernel/distribution/registry.js";
import { asVerb } from "../../kernel/spec/asVerb.js";
import type { CapabilityModule } from "../../kernel/spec/index.js";
import { createCliProjection } from "./cliProjection.js";
import { createVerbs } from "./create.verb.js";

const declared = installedDistribution().config.generators;

/**
 * The `create` capability module, or `undefined` when the distribution
 * declares no generators.
 */
export const createModule: CapabilityModule | undefined =
  declared === undefined
    ? undefined
    : {
        name: "create",
        verbs: Object.values(createVerbs).map(asVerb),
        cliProjection: createCliProjection(),
        help: { group: "Generate code", summary: declared.summary },
        // A flag a binding once took and retired gets the message naming its
        // replacement — scoped to the ONE binding that ever had the flag, so
        // a sibling keeps its honest unknown-option error instead of a
        // migration message about a grammar it never spoke, and to the
        // pre-terminator span: after `--` the spelling is an operand, not
        // the retired flag, so the real parse error stands.
        retiredSyntax: (positionals, scanned) => {
          if (positionals[0] !== "create") return undefined;
          const retired = (declared.retired ?? []).find(
            ({ noun, flag }) =>
              positionals[1] === noun &&
              scanned.some((arg) => arg === flag || arg.startsWith(`${flag}=`)),
          );
          return retired === undefined
            ? undefined
            : `error: unknown option '${retired.flag}' — ${retired.reason}: \`${BIN_NAME} ${retired.replacement}\` (create mirrors summon).`;
        },
      };
