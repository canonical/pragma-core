import { BIN_NAME } from "../../constants.js";
import type { CheckDeclaration } from "../../kernel/distribution/index.js";
import type { VerbSpec } from "../../kernel/spec/index.js";
import { CHECK_BOUNDS } from "./constants.js";
import createCheckFormatters from "./createCheckFormatters.js";
import type { CheckData } from "./types.js";

/** The sentence every declared check's doc ends with: the bounds it reads within. */
const BOUNDS_SENTENCE = `Reads at most ${CHECK_BOUNDS.files} files of up to ${CHECK_BOUNDS.fileBytes / 1024 / 1024} MiB each inside the workspace, and lists at most ${CHECK_BOUNDS.findings} findings.`;

/**
 * The verb for one check the distribution declares: `check <name> <path...>`,
 * and the `check_<name>` tool. It reports through `check`'s own result and
 * verdict, so a failure exits 1 and an MCP result says it failed. It reads
 * only files in the workspace and writes nothing, so unlike `check` itself it
 * is offered over MCP, among the reads. `run` imports the runner, and the
 * runner the distribution's checker, only when the check runs: help and
 * completion never load either.
 *
 * @param declaration - The check, as the distribution declares it.
 * @returns Its verb spec.
 */
export default function createCheckVerb(
  declaration: CheckDeclaration,
): VerbSpec<Record<string, unknown>, CheckData> {
  return {
    path: ["check", declaration.name],
    summary: declaration.summary,
    doc:
      declaration.doc === undefined
        ? BOUNDS_SENTENCE
        : `${declaration.doc} ${BOUNDS_SENTENCE}`,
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
    output: { formatters: createCheckFormatters(`check ${declaration.name}`) },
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
