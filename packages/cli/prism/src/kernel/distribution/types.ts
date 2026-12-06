/**
 * The shape of a distribution: the data one command line is built from.
 *
 * The kernel is generic machinery over a knowledge graph. Everything that makes
 * one command line differ from another — its name, its help, the packs it
 * reads, the nouns those packs declare, the domain terms its graph is read
 * with — is DATA, handed to the kernel once, before anything else loads, by the
 * distribution's entry file (`run(distribution)`). Nothing in the kernel names a
 * distribution; everything it says about itself follows from this object.
 *
 * Plain data on purpose: no class, no lifecycle, no method a reader has to
 * trace. A field is optional only when the kernel has an honest answer for its
 * absence.
 */

import type { GeneratorDefinition } from "@canonical/summon-core";
import type { SurfaceCommand } from "@canonical/summon-core/projection";
import type { PackSource, RawConfig } from "../config/types.js";
import type { PackDefinition } from "../packs/types.js";

/**
 * A pack the distribution declares. Its read stories are typed here, in the
 * pack grammar, because a distribution's stories are compiled into commands at
 * load; a global or project layer's stay opaque until dispatch validates them.
 */
export type DistributionPack =
  | string
  | (PackSource & { readonly stories?: readonly PackDefinition[] });

/** The domain terms the kernel reads a distribution's graph with. */
export interface DeclaredVocabulary {
  /**
   * The property an entity family is addressed by, beside `rdfs:label` — the
   * tokens the index offers as candidates and a bespoke lookup matches on.
   */
  readonly altName: string;
  /** The prompt entity shape the MCP prompt surface reads. */
  readonly prompt: {
    /** The class every prompt entity carries. */
    readonly type: string;
    /** The template body, with `{{arg}}` placeholders. */
    readonly body: string;
    /** Links a prompt to one of its declared arguments. */
    readonly argument: string;
    /** An argument's name. */
    readonly argName: string;
    /** Whether an argument is required. */
    readonly argRequired: string;
  };
}

/**
 * What an agent is told about the distribution's graph when it connects — in
 * the MCP handshake and in the `capabilities` answer. Each sentence is the
 * distribution's: the kernel only says what is true of every graph.
 */
export interface Orientation {
  /** How reads of the graph are scoped and organised (`conventions.model`). */
  readonly model?: string;
  /** Further sentences the handshake carries after the model. */
  readonly notes?: readonly string[];
  /** The domain tools the discovery sequence names as examples. */
  readonly domainTools?: readonly string[];
  /** A prefixed name the resource template describes as an example. */
  readonly exampleEntity?: string;
}

/**
 * A help example a distribution writes for a kernel verb: the words after the
 * binary name, which the kernel spells for the distribution.
 */
export interface ExampleDeclaration {
  readonly args: string;
  readonly note?: string;
}

/**
 * The words a distribution puts on one of the kernel's own verbs, in place of
 * the kernel's neutral ones: what help, the reference and the tool catalogue
 * show. Only wording — never a param, a capability or a behaviour.
 */
export interface VerbWording {
  readonly summary?: string;
  readonly doc?: string;
  readonly useWhen?: string;
  /** The verb's example call, as params. */
  readonly example?: Readonly<Record<string, unknown>>;
  readonly examples?: readonly ExampleDeclaration[];
}

/**
 * A VS Code-family editor extension the distribution's `setup lsp` installs,
 * sideloaded from the VSIX an npm package bundles. Absent, the distribution
 * has no `lsp` setup target, no `setup lsp` verb and no doctor row for it.
 */
export interface EditorExtension {
  /** What setup and doctor call the row (`setup` plan titles). */
  readonly title: string;
  /** What a plan row says it places (`<label> → VS Code`). */
  readonly label: string;
  /** The `setup lsp` verb's summary. */
  readonly summary: string;
  /** When an agent should reach for `setup lsp`. */
  readonly useWhen: string;
  /** The marketplace publisher (`<publisher>.<name>` is the extension id). */
  readonly publisher: string;
  /** The extension name. */
  readonly name: string;
  /** The oldest version that works; an older copy counts as not installed. */
  readonly minVersion: string;
  /** The npm package whose tarball bundles the VSIX. */
  readonly package: string;
  /** The VSIX file's name inside that package. */
  readonly vsix: string;
}

/**
 * One `create` noun: the summon generator command paths it runs, and the words
 * help, the reference and the tool catalogue show for it.
 */
export interface GeneratorBinding {
  /** The noun under `create` (`create <noun>`). */
  readonly noun: string;
  /**
   * The generator command paths it runs (`component/react`). Several paths
   * share a first segment, and the second is picked by {@link choice}.
   */
  readonly paths: readonly string[];
  readonly summary: string;
  readonly useWhen: string;
  /** The verb's example call, as params. */
  readonly example: Readonly<Record<string, unknown>>;
  readonly examples?: readonly ExampleDeclaration[];
  /**
   * For several paths: the positional that picks one (its values are the
   * paths' second segments), and over MCP its default, if any.
   */
  readonly choice?: {
    readonly name: string;
    readonly doc: string;
    readonly default?: string;
  };
  /**
   * The answer naming the directory the generator writes into, jailed to the
   * workspace before anything is written. `under` prefixes it by another
   * answer's value, for a generator that writes beneath a fixed root.
   */
  readonly output?: {
    readonly param: string;
    readonly under?: {
      readonly param: string;
      readonly roots: Readonly<Record<string, string>>;
      readonly otherwise: string;
    };
  };
  /** Answers one path refuses outright, each with the message it gives. */
  readonly refuse?: readonly {
    readonly path: string;
    readonly param: string;
    readonly message: string;
  }[];
}

/**
 * One thing a declared check found in one file. The kernel names the file
 * and keeps nothing else: what a finding says is what the check knows.
 *
 * @experimental The declared-check contract may change while it has one
 *   distribution using it.
 */
export interface CheckerFinding {
  /** A `failure` fails the check; a `warning` is reported and does not. */
  readonly severity: "failure" | "warning";
  readonly message: string;
  /** The rule the finding breaks, as the check names it. */
  readonly rule?: string;
  /** The line, from 1; a column without a line is dropped. */
  readonly line?: number;
  readonly column?: number;
}

/**
 * One file a declared check is handed: its path relative to the workspace,
 * and its text, already read by the kernel.
 *
 * @experimental See {@link CheckerFinding}.
 */
export interface CheckerSource {
  readonly file: string;
  readonly text: string;
}

/**
 * The code behind a declared check: it is handed one file's text at a time
 * and returns what it found in it. It runs in a worker thread with a heap
 * cap, and is stopped at the check's deadline. It never needs the file
 * system: the kernel finds, opens and reads every file, so no checker can be
 * led outside the workspace.
 *
 * @experimental See {@link CheckerFinding}.
 */
export type Checker = (
  source: CheckerSource,
) => readonly CheckerFinding[] | Promise<readonly CheckerFinding[]>;

/**
 * A check the distribution adds under `check` (`check <name> <path...>`): the
 * words help, the reference and the tool catalogue show for it, the files it
 * reads, and where its code is. It reports through `check`'s own result
 * and exit code.
 *
 * @experimental See {@link CheckerFinding}.
 */
export interface CheckDeclaration {
  /**
   * The word after `check` (`check <name>`), and the `check_<name>` tool:
   * lowercase words joined by hyphens.
   */
  readonly name: string;
  readonly summary: string;
  readonly doc?: string;
  readonly useWhen: string;
  /**
   * The paths it takes: the positional's name, what help says of it, and the
   * endings a file must have to be read. A file named on its own needs one;
   * a folder stands for the files beneath it that have one.
   */
  readonly paths: {
    readonly name: string;
    readonly doc: string;
    readonly endings: readonly string[];
  };
  /** The verb's example call, as params. */
  readonly example: Readonly<Record<string, unknown>>;
  readonly examples?: readonly ExampleDeclaration[];
  /**
   * The largest file it reads, in bytes, when smaller than the kernel's own
   * bound; it can only lower that bound.
   */
  readonly maxFileBytes?: number;
  /**
   * How long, in milliseconds, the check may run before it is stopped and
   * answers a failure, when shorter than the kernel's default; it can only
   * lower that default.
   */
  readonly deadline?: number;
  /**
   * Its code, named as data so it can run in a worker thread: a module and
   * the {@link Checker} it exports. The module is resolved as an import
   * written in the distribution's own file would be: a package the
   * distribution's package depends on, or a path beside that file (`./`).
   * It loads only when the check runs.
   */
  readonly checker: { readonly module: string; readonly export: string };
}

/** A flag `create` once took and retired, and the invocation that replaced it. */
export interface RetiredFlag {
  /** The binding whose grammar spoke it. */
  readonly noun: string;
  readonly flag: string;
  /** Why it went (`the framework is now a path segment`). */
  readonly reason: string;
  /** The replacement invocation, without the binary name. */
  readonly replacement: string;
}

/** The generators a distribution's `create` noun runs, as data. */
export interface GeneratorsDeclaration {
  /** The `create` noun's one-line summary on the front door. */
  readonly summary: string;
  /** One binding per `create` noun. */
  readonly bindings: readonly GeneratorBinding[];
  readonly retired?: readonly RetiredFlag[];
}

/**
 * The registered CLI spelling of one generator prompt, captured at build time
 * so the fast paths read a token instead of importing the registration
 * machinery to derive it.
 */
export interface PromptCliSyntax {
  /**
   * The registered flag token (`--component-path`; a default-true confirm
   * registers ONLY its `--no-<kebab>` form).
   */
  readonly flag: string;
  /** Whether the registered flag takes a value. */
  readonly takesValue: boolean;
  /** The prompt name's kebab-case spelling (`componentPath` → `component-path`). */
  readonly kebabName: string;
}

/**
 * The serializable projection of a distribution's generators, written at its
 * build time: what `create`'s params, CLI tree, completion and MCP schemas
 * derive from, so no fast path imports a generator.
 */
export interface GeneratorSurface {
  /** Command path → its projected command. */
  readonly commands: Readonly<Record<string, SurfaceCommand>>;
  /** Command path → prompt name → its registered spelling. */
  readonly syntax: Readonly<
    Record<string, Readonly<Record<string, PromptCliSyntax>>>
  >;
}

/**
 * A distribution's configuration: its identity, its packs and the nouns they
 * declare, and the lowest config layer every read starts from. It is validated
 * by the same `parseRawConfig` as a global or project layer, so `name`,
 * `help` and `issuesUrl` are required here and optional in a layer, where they have no effect.
 */
export interface DistributionConfig extends RawConfig {
  /** The binary name: help, the MCP server, config and cache paths. */
  readonly name: string;
  /** The one-line description help and the MCP handshake open with. */
  readonly help: string;
  /** Where users file issues: help, first-run notes and internal errors. */
  readonly issuesUrl: string;
  /** The packs the distribution reads, with the stories they supply. */
  readonly packs?: readonly DistributionPack[];
  /**
   * What messages call the packs it reads (`design-system packs`); `packs`
   * when absent.
   */
  readonly packsLabel?: string;
  /**
   * The ceiling, in tokens (about four characters each), on the whole MCP
   * tool catalogue it serves. Every distribution serves tools, so each states
   * its own, from measurement; the surface states it and the eval enforces it
   * against the distribution's own catalogue.
   */
  readonly catalogueBudget: number;
  /** What an agent is told about the graph when it connects. */
  readonly orientation?: Orientation;
  /** Wording for the kernel's own verbs, by verb path (`"graph inspect"`). */
  readonly verbs?: Readonly<Record<string, VerbWording>>;
  /** The editor extension `setup lsp` installs. */
  readonly editorExtension?: EditorExtension;
  /** The generators `create` runs. Absent, there is no `create` noun. */
  readonly generators?: GeneratorsDeclaration;
}

/**
 * The npm package that ships the distribution: what `--version` prints, what
 * `info` and `upgrade` check and install, and the Node range `doctor` holds the
 * running Node to. A distribution's own `package.json` satisfies it.
 */
export interface DistributionPackage {
  readonly name: string;
  readonly version: string;
  readonly engines: { readonly node: string };
  /**
   * The URL of a module inside the package (its distribution file's
   * `import.meta.url`): where `info` and `upgrade` find how the package was
   * installed, and `doctor` finds a local checkout's unreleased commits. The
   * program's own modules sit in prism's package, which a distribution's
   * install nests or hoists, so they cannot answer for it.
   */
  readonly url: string;
}

/**
 * A snapshot of the distribution's graph, shipped inside its package so a fresh
 * install answers store-backed reads offline (`scripts/bundle.ts` writes it).
 *
 * The two small artifacts are plain strings. The two large ones are LOADERS:
 * the index is read only by completion and the storeless surfaces, the payload
 * only when the snapshot is first written to the pack cache, and holding either
 * as a value would parse megabytes on every invocation, `--help` included.
 */
export interface EmbeddedSnapshot {
  /** The snapshot's manifest, as JSON — its provenance and content hash. */
  readonly manifest: string;
  /** The read stories the snapshot carries, as JSON. */
  readonly stories: string;
  /** Load the snapshot's entity index, as JSON. */
  readonly index: () => Promise<string>;
  /** Load the snapshot's graph (N-Quads) and SHACL schema (JSON). */
  readonly data: () => Promise<{
    readonly dataNq: string;
    readonly schemaJson: string;
  }>;
}

/** Everything one command line is built from. */
export interface Distribution {
  /** The distribution's configuration. */
  readonly config: DistributionConfig;
  /**
   * The file the configuration is authored in, quoted in diagnostics so a
   * maintainer is sent to a path that exists.
   */
  readonly configFile: string;
  /**
   * The domain terms the kernel reads the distribution's graph with. Absent,
   * the index carries no alternative names and the graph offers no prompts.
   */
  readonly vocabulary?: DeclaredVocabulary;
  /** The package that ships the distribution. */
  readonly package: DistributionPackage;
  /**
   * The directory of skills the package ships, offered after a project's own
   * and the installed ones: a path relative to the package root
   * (`bundled-skills`), or an absolute one. Absent when it ships none.
   */
  readonly skillsDir?: string;
  /** The graph snapshot the package ships. Absent when it ships none. */
  readonly embedded?: EmbeddedSnapshot;
  /**
   * The build-time projection of the generators `config.generators` binds.
   * Required when they are declared.
   */
  readonly generatorSurface?: GeneratorSurface;
  /**
   * Load those generators, by command path — written in the distribution's
   * own package, so its generator packages resolve from there.
   */
  readonly loadGenerators?: () => Promise<
    Readonly<Record<string, GeneratorDefinition>>
  >;
  /**
   * The checks the distribution adds under `check`. Declared here, beside the
   * other code it loads, rather than in `config`: a config layer can set
   * neither, so no project and no package can make the command line run code
   * the distribution did not ship.
   */
  readonly checks?: readonly CheckDeclaration[];
}
