import type { Formatters } from "../../kernel/spec/index.js";
import createCheckFormatters from "./createCheckFormatters.js";
import type { CheckData } from "./types.js";

/** The formatters for `check` itself. */
export const checkFormatters: Formatters<CheckData> =
  createCheckFormatters("check");
