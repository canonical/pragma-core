/**
 * Formatters for `serve`.
 *
 * The ready line is written by the run body the moment the server listens,
 * because the dispatcher renders only once `run` resolves, and `serve`
 * resolves when it stops. What is rendered here is that stop: nothing in
 * plain and llm, where the ready line already said everything, and the
 * envelope in JSON, so a machine reading the stream sees the server end.
 */

import type { Formatters } from "../../kernel/spec/index.js";
import type { ServeData } from "./types.js";

export const serveFormatters: Formatters<ServeData> = {
  plain: () => "",
  llm: () => "",
  json: (data) => JSON.stringify(data),
};
