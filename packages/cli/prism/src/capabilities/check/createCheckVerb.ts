import { BIN_NAME } from "../../constants.js";
import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import type { VerbSpec } from "../../kernel/spec/index.js";
import { createCheckFormatters } from "./check.render.js";
import type { CheckData } from "./types.js";

/**
 * The verb for one check the distribution declares: `check <name> <path...>`,
 * and the `check_<name>` tool. It reports through `check`'s own result and
 * verdict, so a failure exits 1 and an MCP result says it failed. It reads
 * only files in the workspace and writes nothing, so unlike `check` itself it
 * is offered over MCP, among the reads. `run` imports the runner, and the runner the
 * distribution's checker, only when the check runs: help and completion
 * never load either.
 *
 * @param declaration - The check, as the distribution declares it.
 * @returns Its verb spec.
 */
export default function createCheckVerb(
  declaration: CheckDeclaration,
): VerbSpec<Record<string, unknown>, CheckData> {
  const command = `check ${declaration.name}`;
  return {
    path: ["check", declaration.name],
    summary: declaration.summary,
    ...(declaration.doc === undefined ? {} : { doc: declaration.doc }),
    useWhen: declaration.useWhen,
    example: declaration.example,
    params: [
      {
        kind: "string[]",
        name: declaration.paths.name,
        doc: declaration.paths.doc,
        required: true,
        positional: true,
        complete: { kind: "files" },
      },
    ],
    output: { formatters: createCheckFormatters(command) },
    examples: (declaration.examples ?? []).map(({ args, note }) => ({
      cmd: `${BIN_NAME} ${args}`,
      ...(note === undefined ? {} : { note }),
    })),
    capability: {
      needsStore: false,
      mutates: false,
      mcp: {
        expose: true,
        annotations: { readOnlyHint: true, openWorldHint: false },
      },
    },
    run: (params, runtime) =>
      import("./runDeclaredCheck.js").then((m) =>
        m.default(declaration, params[declaration.paths.name], runtime),
      ),
  };
}
