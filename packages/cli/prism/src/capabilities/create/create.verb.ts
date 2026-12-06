/**
 * The `create` verbs — `component` / `package` / `playground` / `desk` /
 * `application` / `page`, the SIX binding-level VerbSpecs (the MCP/covenant/reference grammar). Their params
 * DERIVE mechanically from the generators' own prompts, projected at build
 * time into `createSurface.generated.ts` — no hand mirrors, no flag aliases:
 * the prompt names ARE the param/MCP-arg names, the FLAG tokens are
 * `buildOptionInfo`'s registered forms (a default-true confirm registers
 * ONLY `--no-<kebab>` — the covenant and the doc gate speak that vocabulary
 * through the mount's registered-syntax seam, L-CIS-2), and `component`'s
 * params are the FRAMEWORK UNION of its three declared leaves plus a
 * required, positional `framework` enum derived from the tree segments
 * (L-CIS). The CLI mounts the
 * generator TREE itself (`create component react [component-path]` — see
 * `mount.ts`); these specs are what MCP tools and the emitted surface read.
 *
 * LAZY DISPATCH (R9 + lazy-React): NOTHING of summon-core is imported
 * statically — not even the UI-free projection subpath: this module sits on
 * the capabilities barrel, so `--help` and `__complete` pay its import cost
 * on every spawn, and the projection helpers it needs (`decideInteraction`,
 * `refusalMessage`, `toKebabCase`, …) are only ever called inside `run`.
 * `run` lazily `import()`s `pickGenerator` + summon-core + the projection, so
 * `buildProgram` / `--help` / `__complete` / reads never load summon-core or
 * the generators — and `create --yes` never loads React. The lazy-graph
 * guard in `lazy.test.ts` pins the boundary.
 */

import { isAbsolute } from "node:path";
import type { GeneratorResult } from "@canonical/summon-core";
import type { ProjectedPrompt } from "@canonical/summon-core/projection";
import type { Task } from "@canonical/task";
import { BIN_NAME } from "../../constants.js";
import type { GeneratorBinding } from "../../kernel/distribution/types.js";
import { PragmaError } from "../../kernel/error/index.js";
import type { PragmaRuntime } from "../../kernel/runtime/index.js";
import type { ParamSpec, VerbSpec } from "../../kernel/spec/index.js";
import {
  bindingFor,
  CREATE_BINDINGS,
  CREATE_SURFACE,
  choiceValues,
} from "./constants.js";
import { createFormatters, formatCreatePlan } from "./create.render.js";
import { generatorToParams, promptToParam } from "./generatorToVerbSpec.js";
import { assertInsideWorkspace } from "./pathJail.js";

// =============================================================================
// Params, derived from the projected surface (createSurface.generated.ts)
// =============================================================================

/**
 * A binding's choice — its paths' second segments as a positional enum
 * (`create component <framework>`). REQUIRED unless the binding declares a
 * default: summon has no default framework, and neither does the projection
 * of it.
 */
function choiceParam(binding: GeneratorBinding): ParamSpec {
  const choice = binding.choice as NonNullable<GeneratorBinding["choice"]>;
  return {
    kind: "enum",
    name: choice.name,
    doc: choice.doc,
    values: choiceValues(binding),
    ...(choice.default === undefined
      ? { required: true }
      : { default: choice.default }),
    positional: true,
  } as ParamSpec;
}

/**
 * The UNION of a binding's leaves' prompts (A4): first-seen order over the
 * declared path order; a prompt identical across all declaring leaves keeps
 * its default; a prompt whose default DIFFERS across leaves omits it
 * (`required: false` — the selected leaf's own prompt default applies at run
 * time); a prompt not present on every leaf gets its doc suffixed with the
 * declaring leaves.
 */
function unionChoiceParams(binding: GeneratorBinding): ParamSpec[] {
  const paths = binding.paths;
  const byName = new Map<
    string,
    { prompt: ProjectedPrompt; leaves: string[]; defaults: unknown[] }
  >();
  const order: string[] = [];
  for (const commandPath of paths) {
    const leaf = commandPath.split("/")[1] as string;
    for (const prompt of surfaceFor(commandPath).prompts) {
      let entry = byName.get(prompt.name);
      if (!entry) {
        entry = { prompt, leaves: [], defaults: [] };
        byName.set(prompt.name, entry);
        order.push(prompt.name);
      }
      entry.leaves.push(leaf);
      entry.defaults.push(prompt.default);
    }
  }
  const choiceName = binding.choice?.name ?? "";
  return order.map((name) => {
    const entry = byName.get(name) as NonNullable<
      ReturnType<typeof byName.get>
    >;
    const universal = entry.leaves.length === paths.length;
    const agreed = entry.defaults.every((value) =>
      Object.is(value, entry.defaults[0]),
    );
    const param = promptToParam(
      agreed ? entry.prompt : { ...entry.prompt, default: undefined },
    );
    return {
      ...param,
      ...(universal
        ? {}
        : { doc: `${param.doc} (${choiceName}s: ${entry.leaves.join(", ")})` }),
      ...(agreed ? {} : { required: false }),
    } as ParamSpec;
  });
}

/** The projected surface for a declared path (fails loud on a stale build). */
function surfaceFor(commandPath: string) {
  const surface = CREATE_SURFACE[commandPath];
  if (!surface) {
    throw new Error(
      `the generator surface carries no entry for declared path "${commandPath}" — rerun the distribution's build`,
    );
  }
  return surface;
}

/** A binding's params: its choice and the union of its leaves', or its one leaf's. */
function paramsOf(binding: GeneratorBinding): ParamSpec[] {
  return binding.choice === undefined
    ? generatorToParams(surfaceFor(binding.paths[0] as string).prompts)
    : [choiceParam(binding), ...unionChoiceParams(binding)];
}

/**
 * The two value classes the shared prompt validators reject as workspace
 * ESCAPES — absolute, and any `..` segment: exactly the jail's own
 * non-symlink classes, which the round-9 reorder moved onto the validator
 * tier. Used to keep the jail-tier `recovery` hint on those rejections.
 */
const isEscapeValue = (value: unknown): boolean =>
  typeof value === "string" &&
  (isAbsolute(value) || value.split(/[/\\]/).includes(".."));

// =============================================================================
// The lazy run — the one-line summon↔pragma seam per invocation
// =============================================================================

/**
 * True when a dynamic import failed because the module could not be RESOLVED.
 * summon-core + the generators are now bundled into the binary, so this should
 * not arise; {@link loadCreateRuntime} keeps it as a defensive backstop that
 * turns a resolution failure into a clean gate rather than a raw "internal bug"
 * report. Matched structurally across bun (`ResolveMessage`) and node
 * (`ERR_MODULE_NOT_FOUND`) so a genuine runtime error still propagates.
 */
export function isModuleNotFound(cause: unknown): boolean {
  if (!cause || typeof cause !== "object") return false;
  const { code, name, message } = cause as {
    code?: unknown;
    name?: unknown;
    message?: unknown;
  };
  return (
    code === "ERR_MODULE_NOT_FOUND" ||
    code === "MODULE_NOT_FOUND" ||
    name === "ResolveMessage" ||
    (typeof message === "string" &&
      /cannot find (module|package)/i.test(message))
  );
}

/**
 * Load the create runtime — the generator selector and summon-core.
 *
 * Lazy, and the specifiers stay STATIC so they remain analysable: importing
 * these pulls summon-core and with it React, which must stay off `--help`,
 * completion and every read. The generators load their own templates from their
 * own packages on first `generate()`.
 *
 * A resolution failure means a broken or pruned install, and
 * {@link isModuleNotFound} turns it into a clean refusal rather than an
 * internal-bug report.
 */
async function loadCreateRuntime() {
  try {
    const [summon, projection, pick] = await Promise.all([
      import("@canonical/summon-core"),
      import("@canonical/summon-core/projection"),
      import("./pickGenerator.js"),
    ]);
    return { pickGenerator: pick.pickGenerator, summon, projection };
  } catch (cause) {
    if (isModuleNotFound(cause)) {
      throw new PragmaError({
        code: "UNSUPPORTED",
        message:
          "`create` cannot load its generator runtime — the `@canonical/summon-*` packages it depends on are missing from this install.",
        recovery: {
          message: `Reinstall ${BIN_NAME} to restore its generator dependencies.`,
        },
      });
    }
    throw cause;
  }
}

/**
 * Build the `create` Task for one invocation of a declared COMMAND PATH: pick
 * the generator, pre-validate the provided answers (the shared validator
 * tier), jail its output path (the host backstop, after validation),
 * decide the interaction mode (the ONE shared decision — same function, same
 * inputs as the summon bin), and return `execute` wired to the strategy the
 * mode names.
 *
 * `params` are the EXPLICIT answers only (CLI flags/positional; MCP args
 * carry schema defaults, which is that transport's contract). MCP keeps its
 * plan-first/confirm path untouched — `decideInteraction` is CLI-only.
 *
 * @param commandPath - The declared command path (`component/react`, …).
 * @param params - The provided answers for this invocation.
 * @param rt - The pragma runtime.
 * @returns A `Promise<Task<GeneratorResult>>` (the union's third arm) the
 *   dispatcher/MCP handler awaits into a Task before interpreting.
 */
export async function runCreate(
  commandPath: string,
  params: Record<string, unknown>,
  rt: PragmaRuntime,
): Promise<Task<GeneratorResult>> {
  // Lazy: importing these pulls summon-core (and with it React) — kept off every
  // non-create path. The specifiers stay static so they remain analysable; the
  // embedded `.ejs` manifest is injected here as the disk read's fallback.
  const { pickGenerator, summon, projection } = await loadCreateRuntime();

  const generator = await pickGenerator(commandPath);
  const binding = bindingFor(commandPath);

  // For a binding with a choice, the tree segment is not an answer: drop a
  // stray choice key so the generator (whose prompts never include it) sees
  // only its own answers. A binding without a choice may carry the same name
  // as a real prompt — `package` is where a library chooses none|react|svelte
  // — so it must survive.
  const answers: Record<string, unknown> = { ...params };
  if (binding.choice !== undefined) delete answers[binding.choice.name];
  // An answer this path refuses — one its siblings take and it cannot (the
  // union schema offers it): refused when set, and never passed on.
  for (const refusal of binding.refuse ?? []) {
    if (refusal.path !== commandPath) continue;
    if (answers[refusal.param] === true) {
      throw new PragmaError({ code: "UNSUPPORTED", message: refusal.message });
    }
    delete answers[refusal.param];
  }

  // Reject a flag/arg-provided answer that fails its prompt's own constraint,
  // with a clean INVALID_INPUT (execute re-validates as a backstop). Runs
  // BEFORE the jail: the path prompts' own validators reject absolute/`..`
  // escapes, so an escaping output path fails the SHARED validator line in
  // both hosts (the cross-CLI matrix) and the jail below stays the backstop
  // its docblock claims.
  const output = binding.output;
  const pathParam = output?.under === undefined ? output?.param : undefined;
  const invalid = summon.validateAnswers(generator.prompts, answers);
  if (invalid !== null) {
    // A rejection of the JAILED path param's escape classes (absolute /
    // `..` — the two the round-9 reorder moved off the jail) attaches ONE
    // workspace hint to BOTH classes — the jail's `..`-branch message —
    // deliberately NOT reproducing the jail's per-branch hints (its
    // absolute branch says "Use a path relative to the current
    // directory."; those stay the jail's own, pinned in pathJail.test.ts).
    // The message stays the validator's — the shared cross-host line. A
    // non-escape rejection of the same param (e.g. casing) never carried
    // recovery and still does not.
    const escaped =
      pathParam !== undefined &&
      invalid.startsWith(`Invalid --${projection.toKebabCase(pathParam)} `) &&
      isEscapeValue(answers[pathParam]);
    throw new PragmaError({
      code: "INVALID_INPUT",
      message: invalid,
      ...(escaped
        ? { recovery: { message: "The path must stay inside the workspace." } }
        : {}),
    });
  }

  // SEC-2: reject a path escaping the workspace BEFORE any effect runs — the
  // host-level backstop behind the validators, and the only tier that catches
  // a symlink RESOLVING outside the workspace.
  if (pathParam) assertInsideWorkspace(pathParam, answers[pathParam], rt.cwd);
  if (
    output?.under !== undefined &&
    typeof answers[output.param] === "string"
  ) {
    const { under } = output;
    const root = under.roots[String(answers[under.param])] ?? under.otherwise;
    assertInsideWorkspace(
      output.param,
      `${root}/${answers[output.param]}`,
      rt.cwd,
    );
  }

  // An ABSENT interaction context defaults to `yes: false` — nothing may
  // silently auto-apply just because a caller forgot to say how it is driven.
  const { isTTY, transport, yes, signal, abort } = rt.interaction ?? {
    isTTY: false,
    transport: "cli" as const,
    yes: false,
  };
  const stamp = summon.createGeneratorStamp(generator);

  // MCP: params-or-error, plan-first/confirm — untouched by the decision
  // table (an MCP call is never a terminal session).
  if (transport === "mcp") {
    const prompt = summon.mcpPrompt(answers);
    rt.exec = {
      cwd: rt.cwd,
      promptHandler: prompt,
      onEffectStart: summon.createStampOnEffectStart(stamp),
      onLog: (_level, message) => process.stderr.write(`${message}\n`),
      signal,
    };
    return summon.execute(generator, { prompt, params: answers, signal });
  }

  // The ONE interaction decision (R2) — the same function, over the same five
  // inputs, as the summon bin. The mount refuses before ever loading this
  // runtime; re-deriving here keeps direct kernel callers honest too.
  const { mode } = projection.decideInteraction({
    dryRun: rt.mutation?.preview === true,
    undo: rt.mutation?.undo === true,
    yes: yes === true,
    isTTY: isTTY === true,
    explicitComplete: projection.explicitAnswersComplete(
      generator.prompts,
      answers,
    ),
  });

  if (mode === "refuse") {
    throw new PragmaError({
      code: "INVALID_INPUT",
      message: projection.refusalMessage(
        projection.missingExplicitFlags(generator.prompts, answers),
      ),
    });
  }

  // Wizard: ask exactly the pending prompts — the provided answers are
  // explicit and pre-seeded; `collectAnswers` skips them and evaluates each
  // conditional against the answers as they land (wizard-script parity).
  if (mode === "wizard") {
    // `onCancel` (H2): an in-Ink Ctrl-C during execution aborts the run so the
    // interpreter stops writing — raw mode swallows the SIGINT, so the wizard
    // drives the abort. Shared with setup by construction.
    // `cwd` also reaches the wizard: its confirm-gate preview reads the same
    // jail-checked write root the interpreter resolves effect paths against.
    const session = summon.inkPrompt(generator, {
      signal,
      onCancel: abort,
      cwd: rt.cwd,
      // Flag-provided answers reach the wizard too: without the seed the
      // confirm gate previews with them missing (undefined paths, wrong plan).
      initialAnswers: answers,
    });
    // Thread the per-call write root: the interpreter resolves the generator's
    // relative output paths against `rt.cwd` — the SAME dir the SEC-2 jail
    // validated above — so the write can never escape the checked directory.
    rt.exec = {
      cwd: rt.cwd,
      promptHandler: session.promptHandler,
      onEffectStart: summon.createStampOnEffectStart(
        stamp,
        session.onEffectStart,
      ),
      onEffectComplete: session.onEffectComplete,
      onLog: session.onLog,
      dispose: session.dispose,
      signal,
    };
    return summon.execute(generator, {
      prompt: session.promptHandler,
      params: answers,
      signal,
    });
  }

  // run / batch-dry-run / batch-undo: flags + defaults, never a wizard —
  // `autoPrompt` resolves each unprovided prompt to its default or fails
  // loudly on a missing required answer. Same per-call write root as the
  // wizard branch: `rt.cwd` feeds both the SEC-2 jail and the interpreter's
  // effect-path base, atomically.
  const prompt = summon.autoPrompt(answers);
  rt.exec = {
    cwd: rt.cwd,
    promptHandler: prompt,
    onEffectStart: summon.createStampOnEffectStart(stamp),
    onLog: (_level, message) => process.stderr.write(`${message}\n`),
    signal,
  };
  return summon.execute(generator, { prompt, params: answers, signal });
}

/**
 * The shared capability: storeless, mutating, interactive, MCP-exposed.
 *
 * `destructive: false` is load-bearing (D4): create only WRITES NEW files, so it
 * is explicitly non-destructive. Without it `annotationsFor` emits no
 * `destructiveHint`, and MCP clients default an unset hint on a non-read-only
 * tool to `true` — advertising create as destructive, the opposite of intent.
 */
export const CREATE_CAPABILITY = {
  needsStore: false,
  mutates: true,
  destructive: false,
  interactive: true,
  mcp: {
    expose: true as const,
    annotations: { readOnlyHint: false, openWorldHint: false },
  },
};

/**
 * The shared output spec: the outcome formatters plus the dry-run seam.
 *
 * ONE constant because there are TWO specs per leaf — the binding-level verbs
 * below (what MCP and the emitted surface read) and the per-leaf spec the
 * mount synthesizes for `create component react …` (what a user actually
 * runs). They describe the same generation, so a preview that reached only one
 * of them would be a preview the CLI never showed.
 *
 * `formatPlan` renders through summon's own effect formatter instead of the
 * kernel's raw dump, so the two bins describe the identical tree they write
 * identically. `planData` stays unset — the effects the preview records ARE
 * the plan — which is what leaves the `--format json` dry-run body exactly as
 * it was.
 *
 * It resolves a PROMISE because {@link formatCreatePlan} loads that formatter
 * behind a dynamic `import()`: this constant is reachable from the
 * capabilities barrel, and the whole point of the lazy-dispatch boundary above
 * is that nothing on that graph pays for summon-core on a `--help` spawn.
 */
export const CREATE_OUTPUT: VerbSpec<
  Record<string, unknown>,
  GeneratorResult
>["output"] = {
  formatters: createFormatters,
  formatPlan: (_planData, effects, verbose) =>
    formatCreatePlan(effects, verbose),
};

/**
 * Build the create verb for one binding. `run` presents `Promise<Task<R>>`
 * through the `Task<R>` arm by an honest cast at this one site (mirroring
 * `sources update`): a literal `Promise<Task<R>>` arm in the union would poison
 * async read-verb inference.
 *
 * The binding-level `run` maps its noun (+ its choice) onto the declared
 * command path — the MCP transport's view of the tree.
 */
function createVerb(
  binding: GeneratorBinding,
): VerbSpec<Record<string, unknown>, GeneratorResult> {
  return {
    path: ["create", binding.noun],
    summary: binding.summary,
    useWhen: binding.useWhen,
    example: binding.example,
    params: paramsOf(binding),
    output: CREATE_OUTPUT,
    examples: (binding.examples ?? []).map(({ args, note }) => ({
      cmd: `${BIN_NAME} ${args}`,
      ...(note === undefined ? {} : { note }),
    })),
    capability: CREATE_CAPABILITY,
    run: (params_, rt) => {
      let commandPath = binding.paths[0] as string;
      if (binding.choice !== undefined) {
        const values = choiceValues(binding);
        const value = String(
          params_[binding.choice.name] ?? binding.choice.default ?? "",
        );
        if (!values.includes(value)) {
          throw PragmaError.invalidInput(binding.choice.name, value, {
            validOptions: [...values],
          });
        }
        commandPath = `${binding.noun}/${value}`;
      }
      return runCreate(
        commandPath,
        params_,
        rt,
      ) as unknown as Task<GeneratorResult>;
    },
  };
}

/**
 * The `create` verbs, one per declared binding, by noun. Key order is the
 * distribution's order, which `index.ts` preserves into the command tree,
 * `--help` and the emitted surface.
 */
export const createVerbs: Readonly<
  Record<string, VerbSpec<Record<string, unknown>, GeneratorResult>>
> = Object.fromEntries(
  CREATE_BINDINGS.map((binding) => [binding.noun, createVerb(binding)]),
);
