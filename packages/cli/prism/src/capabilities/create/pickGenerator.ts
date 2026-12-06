import type { GeneratorDefinition } from "@canonical/summon-core";
import { installedDistribution } from "../../kernel/distribution/registry.js";
import { PragmaError } from "../../kernel/error/index.js";
import { isModuleNotFound } from "./moduleNotFound.js";

/**
 * Pick the generator for one FULL COMMAND PATH (`component/react`,
 * `package`, `application/react`) — a straight lookup over the generators the
 * distribution loads, no framework axis: the path IS the identity, exactly as
 * summon's tree keys it. Callers with a kind+choice surface (MCP) map to a
 * path first.
 *
 * The distribution's loader imports its generator packages, and importing
 * them pulls summon-core. So it runs only behind `create`'s lazy `import()`
 * (R9): the fast paths (`buildProgram` / `__complete` / `--help` / reads)
 * never load it, and `create --yes` never loads React either (summon-core's
 * Ink UI is dynamic-only). The loader is written in the distribution's own
 * package, so its generator packages resolve from there, not from prism's.
 *
 * @param commandPath - The declared command path to run.
 * @returns The selected generator definition.
 * @throws PragmaError UNSUPPORTED, with a reinstall hint, when a generator
 *   package the distribution loads is missing from the install.
 * @throws PragmaError INTERNAL when the distribution loads no generator for
 *   the path (callers validate user-facing inputs before mapping to a path).
 */
export async function pickGenerator(
  commandPath: string,
): Promise<GeneratorDefinition> {
  const { config, loadGenerators } = installedDistribution();
  let generators:
    | Awaited<ReturnType<NonNullable<typeof loadGenerators>>>
    | undefined;
  try {
    generators = await loadGenerators?.();
  } catch (cause) {
    if (!isModuleNotFound(cause)) throw cause;
    throw new PragmaError({
      code: "UNSUPPORTED",
      message: `\`create ${commandPath.replaceAll("/", " ")}\` cannot load its generator — a generator package ${config.name} depends on is missing from this install.`,
      recovery: {
        message: `Reinstall ${config.name} to restore its generator packages.`,
      },
    });
  }
  const generator = generators?.[commandPath];
  if (generator === undefined) {
    throw PragmaError.internalError(`missing generator for ${commandPath}`);
  }
  return generator;
}
