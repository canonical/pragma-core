/**
 * The package verbs — `add`, `remove`, `update` (pins in the lock) and `init`
 * (a new local package). Each is its own noun, as `doctor` is.
 */

import { asVerb } from "../../kernel/spec/asVerb.js";
import type { CapabilityModule } from "../../kernel/spec/index.js";
import { addVerb } from "./add.verb.js";
import { initVerb } from "./init.verb.js";
import { removeVerb } from "./remove.verb.js";
import { updateVerb } from "./update.verb.js";

/** The `add` capability module. */
export const addModule: CapabilityModule = {
  name: "add",
  verbs: [asVerb(addVerb)],
};
/** The `remove` capability module. */
export const removeModule: CapabilityModule = {
  name: "remove",
  verbs: [asVerb(removeVerb)],
};
/** The `update` capability module. */
export const updateModule: CapabilityModule = {
  name: "update",
  verbs: [asVerb(updateVerb)],
};
/** The `init` capability module. */
export const initModule: CapabilityModule = {
  name: "init",
  verbs: [asVerb(initVerb)],
};
