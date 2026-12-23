/**
 * @canonical/summon-package
 *
 * Package generators for Summon: scaffold new npm packages with proper
 * configuration, Storybook playgrounds for prototyping components, and desks
 * that hold a product's design.
 */

import type { AnyGenerator } from "@canonical/summon-core";
import { generator as contextGenerator } from "./context/index.js";
import { generator as deskGenerator } from "./desk/index.js";
import { generator as packageGenerator } from "./package/index.js";
import { generator as playgroundGenerator } from "./playground/index.js";

export const generators = {
  context: contextGenerator,
  desk: deskGenerator,
  package: packageGenerator,
  playground: playgroundGenerator,
} as const satisfies Record<string, AnyGenerator>;

export default generators;
