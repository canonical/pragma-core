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
  /** What an agent is told about the graph when it connects. */
  readonly orientation?: Orientation;
  /** Wording for the kernel's own verbs, by verb path (`"graph inspect"`). */
  readonly verbs?: Readonly<Record<string, VerbWording>>;
  /** The editor extension `setup lsp` installs. */
  readonly editorExtension?: EditorExtension;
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
   * and the installed ones. Absent when it ships none.
   */
  readonly skillsDir?: URL;
  /** The graph snapshot the package ships. Absent when it ships none. */
  readonly embedded?: EmbeddedSnapshot;
}
