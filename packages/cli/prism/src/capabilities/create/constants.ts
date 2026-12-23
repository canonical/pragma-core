/**
 * The `create` bindings — read from the installed distribution, which
 * declares which summon generator command paths each `create` noun runs
 * (`DistributionConfig.generators`) and ships their build-time projection
 * (`Distribution.generatorSurface`). Nothing here names a generator: a
 * distribution that declares none has no `create` noun at all.
 *
 * Inert: `create.verb.ts` reads this on the `--help` / `__complete` fast path
 * (`capabilities/lazy.test.ts`), so it reaches the registry and types only.
 */

import { installedDistribution } from "../../kernel/distribution/registry.js";
import type {
  GeneratorBinding,
  PromptCliSyntax,
} from "../../kernel/distribution/types.js";

const distribution = installedDistribution();

/** The `create` nouns the distribution declares, in its order. */
export const CREATE_BINDINGS: readonly GeneratorBinding[] =
  distribution.config.generators?.bindings ?? [];

/** Declared command path → its projected command surface. */
export const CREATE_SURFACE = distribution.generatorSurface?.commands ?? {};

/** Declared command path → prompt name → its registered CLI spelling. */
export const CREATE_CLI_SYNTAX: Readonly<
  Record<string, Readonly<Record<string, PromptCliSyntax>>>
> = distribution.generatorSurface?.syntax ?? {};

/**
 * The binding a `create` noun names.
 *
 * @param noun - The noun under `create`.
 * @returns The binding, or `undefined` when none declares that noun.
 */
export function bindingOf(noun: string): GeneratorBinding | undefined {
  return CREATE_BINDINGS.find((binding) => binding.noun === noun);
}

/**
 * The binding that declares a command path.
 *
 * @param commandPath - A declared command path (`component/react`).
 * @returns The binding.
 * @throws Error for an undeclared path — callers map validated input to paths.
 */
export function bindingFor(commandPath: string): GeneratorBinding {
  const binding = CREATE_BINDINGS.find((candidate) =>
    candidate.paths.includes(commandPath),
  );
  if (binding === undefined) {
    throw new Error(`undeclared command path ${commandPath}`);
  }
  return binding;
}

/**
 * The values a binding's choice takes: the second segment of each path.
 *
 * @param binding - A binding with several paths.
 * @returns The segments, in declared order.
 */
export function choiceValues(binding: GeneratorBinding): readonly string[] {
  return binding.paths.map((commandPath) => commandPath.split("/")[1] ?? "");
}
