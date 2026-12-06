/**
 * The program: what runs once the entry file has installed its distribution
 * (`run.ts`).
 *
 * The composition root. Ordered early exits keep the hot paths minimal and
 * side-effect-free: `mcp serve` serves over stdio (D9); `__complete` resolves
 * completions storelessly *before* first-run so the greeting never leaks into a
 * shell buffer; `--version` prints and exits. Otherwise: parse global flags,
 * reject a bad `--format`, run first-run onboarding, then build the Commander
 * program from the capabilities and dispatch. Heavy modules are dynamic-imported
 * so `--help`/`__complete` load neither zod nor any verb run body.
 *
 * @note Impure — reads argv/env, writes stdout/stderr, sets the exit code.
 */

import type { Command } from "commander";
import {
  BIN_NAME,
  DETAIL_LEVELS,
  ISSUES_URL,
  PROGRAM_DESCRIPTION,
  VERSION,
} from "./constants.js";
import type { PackDefinition } from "./kernel/packs/types.js";
import type { CapabilityModule } from "./kernel/spec/types.js";

/**
 * The flags a bare invocation answers itself. `--version` returns earlier; the
 * help form falls through to the front door, which IS its answer — so the
 * unknown-flag guard must not mistake it for a typo. One spelling per flag:
 * no `-h`/`-v` shorts exist anywhere on the surface.
 */
const ROOT_FLAGS = new Set(["--help", "--version"]);

/**
 * Run the command line for `process.argv`.
 *
 * @note Impure — reads argv/env, writes stdout/stderr, sets the exit code.
 */
export async function main(): Promise<void> {
  const argv = process.argv.slice(2);

  // 1. MCP server entry (D9) — `pragma mcp serve` serves over stdio.
  //    The exit is NARROW on purpose: argv must be EXACTLY those two tokens.
  //    The server's startup has to stay minimal and stdio-pure (no first-run
  //    banner, no config read, nothing on stdout but JSON-RPC), which is what
  //    this shortcut buys — but the noun itself is ordinary grammar, so
  //    `pragma mcp`, `pragma mcp --help` and `pragma mcp serve --help` fall
  //    through to the same help machinery every other noun uses, and root
  //    help's promise that `--help` works on any command becomes true.
  //    Matching on a PREFIX would extend that purity budget to malformed argv
  //    it was never bought for: `mcp serve extra` would serve instead of
  //    letting Commander reject the excess argument, and `mcp serve --version`
  //    would serve instead of answering the global flag. Anything suffixed
  //    falls through to the ordinary grammar, which owns both jobs.
  if (argv.length === 2 && argv[0] === "mcp" && argv[1] === "serve") {
    const [{ serveMcp }, { capabilities }] = await Promise.all([
      import("./kernel/project/mcp/serve.js"),
      import("./capabilities/index.js"),
    ]);
    await serveMcp(capabilities);
    return;
  }

  // 2. Completion resolver — storeless, and reached before anything that could
  //    print, so a completion request is never polluted by a hint.
  //    Protocol: `pragma __complete -- <words…>`; the first `--` is framing
  //    (tolerated absent) and is stripped here so a later bare `--` stays the
  //    user's end-of-options. Candidates go to stdout newline-delimited (zero
  //    candidates → zero bytes); the entity tier reads the active pack's index
  //    (storeless), never the store; `runComplete` never throws.
  if (argv[0] === "__complete") {
    const project = await readProject();
    const [{ runComplete }, { indexCompletionEnv }, { capabilities }] =
      await Promise.all([
        import("./kernel/completion/complete.js"),
        import("./kernel/completion/entitySource.js"),
        import("./capabilities/index.js"),
      ]);
    const words = argv[1] === "--" ? argv.slice(2) : argv.slice(1);
    const matches = await runComplete(
      words,
      (await withProject(capabilities, project)).modules,
      await indexCompletionEnv(process.cwd()),
    );
    // A candidate can come from a pack's index or a project's story: third
    // party text, so it loses its control characters before the shell sees it.
    const { displaySafe } = await import("./kernel/render/displaySafe.js");
    const safe = matches.map(displaySafe).filter((match) => match !== "");
    if (safe.length > 0) process.stdout.write(`${safe.join("\n")}\n`);
    return;
  }

  // 2b. Internal store smoke probe — boots the embedded pack (oxigraph WASM +
  //     pack cache). Not a user command; the WASM-embed smoke test spawns it.
  if (argv[0] === "__store-probe") {
    const { runStoreProbe } = await import("./kernel/runtime/probe.js");
    process.stdout.write(`${await runStoreProbe()}\n`);
    return;
  }

  const {
    findValuedVerbose,
    parseGlobalFlags,
    readRawDetail,
    readRawFormat,
    stripGlobalFlags,
  } = await import("./kernel/project/cli/globalFlags.js");
  const globalFlags = parseGlobalFlags(argv);

  // 3. `--version` is global — print and exit wherever it appears.
  if (argv.some((arg) => arg === "--version")) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  // 4. Reject a bad global-flag value early (help still prints regardless):
  //    an unknown `--format`, an unrecognized `--detail` level (which used to
  //    be dropped silently — the same defect class as a filter that
  //    evaporates), and a valued `--verbose=<x>` (the flag takes no value;
  //    accepting-and-ignoring one would be a silent no-op).
  const explicitHelp = argv.some((arg) => arg === "--help");
  const jsonMode = globalFlags.format === "json";
  if (!explicitHelp) {
    const rawFormat = readRawFormat(argv);
    if (
      rawFormat !== undefined &&
      !["plain", "llm", "json"].includes(rawFormat)
    ) {
      await rejectGlobalValue(
        "format",
        rawFormat,
        ["plain", "llm", "json"],
        jsonMode,
      );
      return;
    }
    const rawDetail = readRawDetail(argv);
    if (
      rawDetail !== undefined &&
      !(DETAIL_LEVELS as readonly string[]).includes(rawDetail)
    ) {
      await rejectGlobalValue(
        "detail",
        rawDetail,
        [...DETAIL_LEVELS],
        jsonMode,
      );
      return;
    }
    const valuedVerbose = findValuedVerbose(argv);
    if (valuedVerbose !== undefined) {
      const { PragmaError } = await import("./kernel/error/PragmaError.js");
      await renderStartupError(
        new PragmaError({
          code: "INVALID_INPUT",
          message: `\`--verbose\` takes no value; \`${valuedVerbose}\` is not a flag of this program.`,
          recovery: { message: "Use `--verbose` on its own." },
        }),
        jsonMode,
      );
      return;
    }
  }

  // 5. Load the capability registry — the command tree's data. Commander and
  //    the program builder are NOT loaded yet: the bare-invocation branch
  //    below answers `--help` and the front door from the registry alone, so
  //    the help fast path never pays for the parser it will not run.
  const args = stripGlobalFlags(argv);
  const dispatching = !explicitHelp && args.some((arg) => !arg.startsWith("-"));
  // Help and completion read the project's recorded nouns; a command that
  // runs evaluates its config, before the program loads, so what reads the
  // project's stories at load (the tier setting) sees the current ones.
  const project = await readProject();
  const evaluated = dispatching ? await evaluateProject() : undefined;
  const { capabilities } = await import("./capabilities/index.js");
  // Help and the front door list the project's own nouns too; dispatch
  // merges them itself, below.
  const helpTree = await withProject(capabilities, project);

  // 6. A bare invocation (no command token — argv empty or only global flags)
  //    prints the curated front door instead of exiting silently. Uses the
  //    static capabilities — the front door never reads config or stories.
  if (!args.some((arg) => !arg.startsWith("-"))) {
    // `args` is argv with the global flags already stripped, so a token still
    // starting with `-` here is a flag this program does not have — EXCEPT the
    // two the front door itself answers, which reach this branch by design.
    // Commander rejects unknown flags below the root; without this the ROOT
    // answered a typo with the front door and exit 0, so `pragma --detial
    // standard` read as success.
    const unknownFlag = args.find(
      (arg) => arg.startsWith("-") && !ROOT_FLAGS.has(arg),
    );
    if (unknownFlag !== undefined) {
      const [
        { PragmaError },
        { renderErrorPlain, renderErrorJson },
        { mapExitCode },
      ] = await Promise.all([
        import("./kernel/error/PragmaError.js"),
        import("./kernel/error/renderError.js"),
        import("./kernel/project/cli/exitCodes.js"),
      ]);
      const error = new PragmaError({
        code: "INVALID_INPUT",
        message: `Unknown option "${unknownFlag}".`,
        recovery: {
          message: "Run with `--help` to see the available options.",
        },
      });
      process.stderr.write(
        `${
          globalFlags.format === "json"
            ? renderErrorJson(error)
            : renderErrorPlain(error)
        }\n`,
      );
      process.exitCode = mapExitCode(error.code);
      return;
    }

    const { formatRootHelp, placedNouns } = await import(
      "./kernel/project/cli/rootHelp.js"
    );
    const live = helpTree.modules
      .flatMap((module) => [...module.verbs])
      .filter((verb) => !verb.hidden);
    process.stdout.write(
      `${formatRootHelp(
        BIN_NAME,
        PROGRAM_DESCRIPTION,
        live,
        VERSION,
        ISSUES_URL,
        globalFlags,
        placedNouns(helpTree.modules),
      )}\n`,
    );
    writeUnrecorded(helpTree.unrecorded);
    // The front door is a read, so it is where the un-set-up hint belongs: the
    // machine's state is the presence of the global config, and nothing is
    // written to discover it.
    const { setupHintLines } = await import("./kernel/config/firstRun.js");
    const hint = setupHintLines();
    if (hint.length > 0) process.stderr.write(`\n${hint.join("\n")}\n`);
    return;
  }

  // A real command merges the package- and config-declared story packs into the
  // tree (DISPATCH only); `--help` stays on the static, storeless capabilities
  // so its budget and the golden hold. An invalid CONFIG story surfaces as a
  // rendered error; a package story that cannot be used is named on stderr and
  // the command carries on (it is third-party data, and failing here would take
  // `sources update` and `doctor` — the only recoveries — down with it).
  let modules = helpTree.modules;
  // The project hint belongs to root help only (above), not every page.
  if (!explicitHelp) {
    try {
      const { loadEffectiveModules } = await import(
        "./kernel/packs/collect.js"
      );
      const effective = await loadEffectiveModules(
        capabilities,
        process.cwd(),
        evaluated,
      );
      modules = effective.modules;
      if (globalFlags.quiet !== true) {
        for (const problem of effective.problems) {
          process.stderr.write(
            `Ignored story ${problem.source}: ${problem.message}\n`,
          );
        }
      }
    } catch (error) {
      await renderStartupError(error, globalFlags.format === "json");
      return;
    }
  }
  const verbs = modules.flatMap((module) => [...module.verbs]);

  // Module-owned noun mounts (CapabilityModule.cliProjection), keyed by the
  // module's noun. A module's verbs all share their noun, so the module name
  // is that noun for every module that declares a mount.
  const mounts = new Map(
    modules.flatMap((module) =>
      module.cliProjection
        ? [[module.name, module.cliProjection] as const]
        : [],
    ),
  );

  // A mount may defer its registration machinery behind `prepare()` (the
  // fast paths import the projection hook without ever mounting) — resolve
  // every deferred import before the tree is built, alongside the program
  // builder's own deferred load.
  const [{ buildProgram }, { placedNouns }] = await Promise.all([
    import("./kernel/project/cli/buildProgram.js"),
    import("./kernel/project/cli/rootHelp.js"),
    ...[...mounts.values()].map((projection) => projection.prepare?.()),
  ]);
  const program = buildProgram(verbs, {
    globalFlags,
    programName: BIN_NAME,
    description: PROGRAM_DESCRIPTION,
    version: VERSION,
    mounts,
    placed: placedNouns(modules),
  });
  // Silence Commander's default stderr writer on EVERY command, not just the
  // root — otherwise a bad subcommand/option prints Commander's raw `error: …`
  // line alongside (and duplicating) the designed diagnostic.
  silenceCommanderErrors(program);

  try {
    await program.parseAsync(args, { from: "user" });
  } catch (error) {
    await handleProgramError(error, argv, globalFlags.format, modules);
  }
}

/**
 * Reject an invalid global-flag value before dispatch: one renderer for the
 * `--format`/`--detail` guards, so every validated global value flag fails
 * with the same invalid-input shape and its valid list.
 */
async function rejectGlobalValue(
  name: string,
  value: string,
  validOptions: readonly string[],
  jsonMode: boolean,
): Promise<void> {
  const { PragmaError } = await import("./kernel/error/PragmaError.js");
  await renderStartupError(
    PragmaError.invalidInput(name, value, {
      validOptions: [...validOptions],
    }),
    jsonMode,
  );
}

/**
 * Render a startup error (e.g. an invalid config story pack) before the command
 * tree is built, mapping it to stderr + an exit code — the same envelope
 * dispatch uses, so a bad `stories` entry surfaces identically to a run error.
 */
async function renderStartupError(
  error: unknown,
  jsonMode: boolean,
): Promise<void> {
  const [
    { PragmaError },
    { renderErrorPlain, renderErrorJson },
    { mapExitCode },
  ] = await Promise.all([
    import("./kernel/error/PragmaError.js"),
    import("./kernel/error/renderError.js"),
    import("./kernel/project/cli/exitCodes.js"),
  ]);
  const pragmaError =
    error instanceof PragmaError
      ? error
      : PragmaError.internalError(
          error instanceof Error ? error.message : String(error),
        );
  process.stderr.write(
    `${jsonMode ? renderErrorJson(pragmaError) : renderErrorPlain(pragmaError)}\n`,
  );
  process.exitCode = mapExitCode(pragmaError.code);
}

/** Silence Commander's built-in stderr writer on a command and all descendants. */
function silenceCommanderErrors(command: Command): void {
  command.configureOutput({ writeErr: () => {} });
  for (const child of command.commands) silenceCommanderErrors(child);
}

/**
 * Map a thrown parse error onto stderr + an exit code. Verb run errors are
 * handled inside dispatch; this catches Commander parse failures.
 */
async function handleProgramError(
  error: unknown,
  argv: readonly string[],
  format: import("./constants.js").OutputFormat,
  modules: readonly import("./kernel/spec/types.js").CapabilityModule[],
): Promise<void> {
  const verbs = modules.flatMap((module) => [...module.verbs]);
  const { CommanderError } = await import("commander");

  if (error instanceof CommanderError) {
    if (
      error.code === "commander.helpDisplayed" ||
      error.code === "commander.version"
    ) {
      process.exitCode = 0;
      return;
    }
    if (error.code === "commander.help") {
      // Respect the help error's OWN exit code: `help({ error: true })` — a
      // bare namespace with children, help written to stderr — carries 1;
      // a stdout help carries 0.
      process.exitCode = error.exitCode;
      return;
    }

    // A parse failure whose argv still speaks a retired module grammar gets
    // that module's designed migration message (the module authors the text;
    // the kernel only routes — `CapabilityModule.retiredSyntax`).
    const { selectScanSpan, stripGlobalFlags } = await import(
      "./kernel/project/cli/globalFlags.js"
    );
    const strippedArgs = stripGlobalFlags(argv);
    const strippedPositionals = strippedArgs.filter(
      (arg) => !arg.startsWith("-"),
    );
    const scanned = selectScanSpan(strippedArgs);
    const retired = modules
      .map((module) => module.retiredSyntax?.(strippedPositionals, scanned))
      .find((message) => message !== undefined);
    if (retired !== undefined) {
      const [{ PragmaError }, { renderErrorForFormat }] = await Promise.all([
        import("./kernel/error/PragmaError.js"),
        import("./kernel/error/renderError.js"),
      ]);
      // Explicit --format json/llm envelope (the kernel's one gate+renderer
      // decision); plain keeps the designed raw line.
      const rendered = renderErrorForFormat(
        new PragmaError({
          code: "INVALID_INPUT",
          message: retired.replace(/^error:\s*/i, ""),
        }),
        format,
      );
      process.stderr.write(`${rendered ?? retired}\n`);
      process.exitCode = 2;
      return;
    }
    if (error.code === "commander.unknownCommand") {
      const { curatedSuggestions, nounVerbMap, resolveUnknownCommand } =
        await import("./kernel/project/cli/suggest.js");
      const unknown = resolveUnknownCommand(
        strippedPositionals,
        nounVerbMap(verbs),
      );
      if (unknown) {
        // Route through the same PragmaError + renderers as every other error,
        // so the plain path gets the `Error:` prefix and the shared "Did you
        // mean?" list instead of a second, inline rendering — and an explicit
        // machine format gets the same envelope every other usage error
        // emits (the kernel's one gate+renderer decision; plain and json
        // bytes unchanged by construction).
        const [
          { PragmaError },
          { renderErrorForFormat, renderErrorPlain },
          { suggestNames },
        ] = await Promise.all([
          import("./kernel/error/PragmaError.js"),
          import("./kernel/error/renderError.js"),
          import("./kernel/project/cli/suggestNames.js"),
        ]);
        const curated = curatedSuggestions(unknown.token);
        const suggestions = curated
          ? [...curated]
          : suggestNames(unknown.token, [...unknown.candidates]);
        // In a project whose config declares nouns, a noun the config reads
        // from a file it does not import may be missing from a cached
        // evaluation: name the bypass.
        const { findProjectConfig } = await import(
          "./kernel/config/findProjectConfig.js"
        );
        const { NO_CONFIG_CACHE_ENV } = await import(
          "./kernel/config/evaluateProjectConfig.js"
        );
        const unknownError = PragmaError.unknownVerb(unknown.token, {
          suggestions,
          ...(findProjectConfig(process.cwd()) === undefined
            ? {}
            : {
                recovery: {
                  message: `If ${unknown.token} is one of this project's own commands, its config may read a file it does not import: run again with ${NO_CONFIG_CACHE_ENV}=1 to evaluate it fresh.`,
                },
              }),
        });
        process.stderr.write(
          `${renderErrorForFormat(unknownError, format) ?? renderErrorPlain(unknownError)}\n`,
        );
      }
      process.exitCode = 2;
      return;
    }

    // Other usage errors (missing argument, unknown option, bad choice). Under
    // an explicit --format json/llm these route through the same error
    // envelope agents parse (the kernel's one gate+renderer decision — the
    // llm half used to split this one taxonomy class: an excess positional
    // enveloped while an unknown option stayed raw prose).
    const [{ PragmaError }, { renderErrorForFormat }] = await Promise.all([
      import("./kernel/error/PragmaError.js"),
      import("./kernel/error/renderError.js"),
    ]);
    const rendered = renderErrorForFormat(
      new PragmaError({
        code: "INVALID_INPUT",
        message: error.message.replace(/^error:\s*/i, ""),
      }),
      format,
    );
    process.stderr.write(`${rendered ?? error.message}\n`);
    process.exitCode = 2;
    return;
  }

  const [
    { PragmaError },
    { renderErrorPlain, renderErrorJson },
    { mapExitCode },
  ] = await Promise.all([
    import("./kernel/error/PragmaError.js"),
    import("./kernel/error/renderError.js"),
    import("./kernel/project/cli/exitCodes.js"),
  ]);
  const pragmaError =
    error instanceof PragmaError
      ? error
      : PragmaError.internalError(
          error instanceof Error ? error.message : String(error),
        );
  process.stderr.write(
    `${format === "json" ? renderErrorJson(pragmaError) : renderErrorPlain(pragmaError)}\n`,
  );
  process.exitCode = mapExitCode(pragmaError.code);
}

/**
 * Read the current project's recorded nouns — the cache only, never the
 * config — and record their stories before the program loads (the tier
 * setting reads them at load).
 *
 * @returns The project's recorded nouns.
 * @note Impure — reads the project-nouns cache.
 */
async function readProject() {
  const [{ readProjectNouns }, { installProjectStories }] = await Promise.all([
    import("./kernel/packs/projectNouns.js"),
    import("./kernel/distribution/registry.js"),
  ]);
  const project = await readProjectNouns(process.cwd());
  installProjectStories(project.stories);
  return project;
}

/**
 * The capabilities with the project's recorded nouns compiled in, for help
 * and completion.
 *
 * @param capabilities - The program's own capabilities.
 * @param project - The project's recorded nouns.
 * @returns The modules, and whether the project's nouns are unrecorded.
 */
async function withProject(
  capabilities: readonly CapabilityModule[],
  project: Awaited<ReturnType<typeof readProject>>,
): Promise<{
  readonly modules: readonly CapabilityModule[];
  readonly unrecorded: boolean;
}> {
  const { projectModules } = await import("./kernel/packs/projectNouns.js");
  return {
    modules: projectModules(capabilities, project),
    unrecorded: project.unrecorded === true,
  };
}

/** Say on stderr when this project's own commands are not known yet. */
function writeUnrecorded(unrecorded: boolean): void {
  if (!unrecorded) return;
  process.stderr.write(
    "\nThis project's own commands appear after the first command run in this project.\n",
  );
}

/**
 * Evaluate the project's config for a command that runs, and record its
 * stories before the program loads. A failure is left to dispatch, which
 * reads the config again and reports it.
 *
 * @returns The config layers, or `undefined` when they did not load.
 * @note Impure — evaluates the project config.
 */
async function evaluateProject() {
  const [{ readConfig }, { installProjectStories }] = await Promise.all([
    import("./kernel/config/readConfig.js"),
    import("./kernel/distribution/registry.js"),
  ]);
  try {
    const layers = await readConfig(process.cwd());
    const declared = [
      ...(layers.origins.packs === "project"
        ? (layers.config.packs ?? [])
        : []
      ).flatMap((pack) =>
        typeof pack === "string" ? [] : (pack.stories ?? []),
      ),
      ...(layers.origins.stories === "project"
        ? (layers.config.stories ?? [])
        : []),
    ] as PackDefinition[];
    installProjectStories(declared);
    return layers;
  } catch {
    return undefined;
  }
}
