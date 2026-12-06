import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import chalk from "chalk";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { installDistribution } from "./kernel/distribution/registry.js";
import type { VerbSpec } from "./kernel/spec/types.js";

// A fork's distribution. Everything the kernel says about itself must follow
// from THIS object — that is the whole claim under test. Installed at the top
// level, before any module that reads identity at load is imported below.
installDistribution({
  config: {
    name: "orchard",
    help: "Explore the orchard graph",
    colophon: {
      markdown: "Made by the kitchen, one dish at a time.",
      summary: "Kitchen-made.",
    },
    issuesUrl: "https://example.invalid/orchard/issues",
    packs: [],
    prefixes: { orc: "https://example.invalid/orchard/" },
    channel: "normal",
    detail: "standard",
    // The fork words one kernel verb with its own entities.
    verbs: {
      "graph inspect": {
        example: { uri: "orc:soup" },
        examples: [{ args: "graph inspect orc:soup", note: "one dish" }],
      },
    },
  },
  configFile: "orchard.conf.ts",
  package: {
    name: "@example/orchard-cli",
    version: "9.9.9",
    engines: { node: ">=24" },
    url: import.meta.url,
  },
  // The fork's package ships its own skills directory, at a path of its own.
  skillsDir: pathToFileURL(
    `${mkdtempSync(join(tmpdir(), "orchard-skills-"))}/`,
  ),
  // The fork's domain vocabulary, declared beside its identity. Every read of
  // a domain term must follow from THIS object, which the last case below
  // asserts by capturing the SPARQL the readers actually emit.
  vocabulary: {
    altName: "orc:name",
    prompt: {
      type: "orc:Prompt",
      body: "orc:promptBody",
      argument: "orc:promptArgument",
      argName: "orc:argName",
      argRequired: "orc:argRequired",
    },
  },
});

/** Anything that would betray THIS distribution leaking through the kernel. */
const THIS_DISTRIBUTION = /pragma|canonical|design[- ]system|recipe/i;

/**
 * THIS distribution's name alone. The generated reference legitimately carries
 * bundled-pack CONTENT a fork owns and edits — `@canonical/…` package names in
 * `create` examples, `ds:`/`cs:` entity values — so the reference probe below
 * is scoped to the one token that must never survive a rename.
 */
const THIS_NAME = /\bpragma\b/i;

// chalk paints ANSI when GITHUB_ACTIONS is set even off a TTY, which would
// break the plain-text structure assertions below.
const prevChalkLevel = chalk.level;
chalk.level = 0;
afterAll(() => {
  chalk.level = prevChalkLevel;
});

const originalConfigHome = process.env.XDG_CONFIG_HOME;
const originalDataHome = process.env.XDG_DATA_HOME;
afterEach(() => {
  process.env.XDG_CONFIG_HOME = originalConfigHome;
  process.env.XDG_DATA_HOME = originalDataHome;
});

/** A pack-contributed noun the kernel has never heard of. */
const dishList: VerbSpec = {
  path: ["dish", "list"],
  summary: "List every dish in the graph.",
  params: [],
  output: {
    formatters: {
      plain: (d) => String(d),
      llm: (d) => String(d),
      json: (d) => JSON.stringify(d),
    },
  },
  capability: { needsStore: false, mutates: false, mcp: { expose: true } },
  run: async () => null,
};

describe("identity projection — a fork changes values, not code (PROTECTED)", () => {
  it("names the bin, the MCP server, and the recovery prefix from the distribution", async () => {
    const c = await import("./constants.js");
    expect(c.BIN_NAME).toBe("orchard");
    expect(c.MCP_SERVER_NAME).toBe("orchard");
    expect(c.RECOVERY_CLI_PREFIX).toBe("orchard ");
    expect(c.PROGRAM_DESCRIPTION).toBe("Explore the orchard graph");
    expect(c.ISSUES_URL).toBe("https://example.invalid/orchard/issues");
  });

  it("installs its completion script under the fork's name, in all three shells", async () => {
    // The basename is load-bearing, not cosmetic — `shell.ts` records what each
    // shell measurably does with it (fish and bash-completion autoload BY the
    // command's name; zsh binds by the `#compdef` tag but autoloads a function
    // named after the file). A mismatch installs a file the shell never loads
    // while `setup completions` prints success, `doctor` passes, and TAB does
    // nothing. It can only be pinned from a fork: with the distribution named
    // `pragma` a hardcoded literal and `BIN_NAME` agree by construction, so a
    // test in `setup.test.ts` cannot fail. Here they cannot agree by accident.
    const { completionScriptPath } = await import(
      "./capabilities/setup/shell.js"
    );
    expect(basename(completionScriptPath("zsh"))).toBe("_orchard");
    expect(basename(completionScriptPath("bash"))).toBe("orchard");
    expect(basename(completionScriptPath("fish"))).toBe("orchard.fish");
  });

  it("renders a front door that names only the fork", async () => {
    const { BIN_NAME, PROGRAM_DESCRIPTION } = await import("./constants.js");
    const { formatRootHelp } = await import("./kernel/project/cli/rootHelp.js");
    const { configModule } = await import("./capabilities/config/index.js");
    const { upgradeModule } = await import("./capabilities/upgrade/index.js");
    const { colophonModule } = await import("./capabilities/colophon/index.js");

    const help = formatRootHelp(
      BIN_NAME,
      PROGRAM_DESCRIPTION,
      [
        dishList,
        ...configModule.verbs,
        ...upgradeModule.verbs,
        ...colophonModule.verbs,
      ],
      "9.9.9",
      "https://orchard.test/issues",
      // A human at a terminal: the fork's own art (it declares none) would
      // print here, so the assertions below see the widest page.
      { llm: false, format: "plain", verbose: false },
      [],
    );

    expect(help).not.toMatch(THIS_DISTRIBUTION);
    // The fork's own name and its own version — the header stamps the build
    // exactly as `--version` reports it, and neither half names this
    // distribution.
    expect(help).toMatch(/^orchard v9\.9\.9 — Explore the orchard graph$/m);
    // The pack noun leads the page untitled, and the blurb is not repeated as
    // a heading three lines under the header that already carries it.
    expect(help).toMatch(/^Usage: orchard .*\n\n {2}dish\b/m);
    expect(help.match(/Explore the orchard graph/g)).toHaveLength(1);
    expect(help).toContain("Read and write orchard configuration");
  });

  it("orients an MCP agent with the fork's identity", async () => {
    const { buildInstructions } = await import(
      "./kernel/project/mcp/instructions.js"
    );
    const { emitSurface } = await import("./kernel/spec/emitSurface.js");
    const { capabilities } = await import("./capabilities/index.js");

    // The `pragma:` resource scheme is covenant-frozen PROTOCOL identity
    // (surface.v2.json), not copy. The orientation DERIVES it from the emitted
    // surface, so mask exactly what the surface declares — a leak the kernel
    // authored itself would survive this substitution and fail below.
    const { resources } = emitSurface(capabilities).mcpSurface;
    expect(resources.length).toBeGreaterThan(0);
    const text = resources.reduce(
      (orientation, template) => orientation.replace(template, "<resource>"),
      buildInstructions(capabilities),
    );

    expect(text).not.toMatch(THIS_DISTRIBUTION);
    // No punctuation is appended to the fork's `help` phrase.
    expect(text.startsWith("orchard — Explore the orchard graph (")).toBe(true);
  });

  it("serves resources and orientation under the fork's own name, with no borrowed sentence", async () => {
    const { emitSurface } = await import("./kernel/spec/emitSurface.js");
    const { capabilities } = await import("./capabilities/index.js");
    const { CONVENTIONS, ORIENTATION } = await import(
      "./capabilities/capabilities/catalog.js"
    );
    expect(emitSurface(capabilities).mcpSurface.resources).toEqual([
      "orchard:{+uri}",
    ]);
    // The fork declares no orientation: the kernel says only what is true of
    // every graph.
    expect(CONVENTIONS.model).toBeUndefined();
    expect(ORIENTATION.conventions).toEqual([CONVENTIONS.system]);
  });

  it("words a kernel verb with the fork's own examples, spelled with its name", async () => {
    const { capabilities } = await import("./capabilities/index.js");
    const inspect = capabilities
      .flatMap((module) => module.verbs)
      .find((verb) => verb.path.join(" ") === "graph inspect");
    expect(inspect?.example).toEqual({ uri: "orc:soup" });
    expect(inspect?.examples).toEqual([
      { cmd: "orchard graph inspect orc:soup", note: "one dish" },
    ]);
  });

  it("offers no editor extension it does not declare", async () => {
    const { capabilities } = await import("./capabilities/index.js");
    const { OFFERED_TARGET_IDS } = await import("./capabilities/setup/plan.js");
    const { TARGETS } = await import("./capabilities/setup/targets.js");
    const paths = capabilities
      .flatMap((module) => module.verbs)
      .map((verb) => verb.path.join(" "));
    expect(paths).toContain("setup mcp");
    expect(paths).not.toContain("setup lsp");
    // Nor generators: with no `create` declared there is no `create` noun.
    expect(paths.some((path) => path.startsWith("create "))).toBe(false);
    expect(OFFERED_TARGET_IDS).not.toContain("lsp");
    expect(TARGETS.map((target) => target.id)).not.toContain("lsp");
  });

  it("hints at a first-time user in the fork's own name", async () => {
    process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), "identity-"));
    const { setupHintLines } = await import("./kernel/config/firstRun.js");
    const { globalConfigPath } = await import("./kernel/config/paths.js");

    const hint = setupHintLines().join("\n");

    // The hint names the fork's issues URL and its own setup command; the XDG
    // namespace has to follow the fork's name too or the path assertion fails.
    expect(hint).not.toMatch(THIS_DISTRIBUTION);
    expect(globalConfigPath()).toContain("/orchard/");
    expect(hint).toContain("https://example.invalid/orchard/issues");
    expect(hint).toContain("orchard setup");
  });

  it("narrates the colophon the fork declares, titled with the fork's name", async () => {
    // The toolchain colophon is DECLARED content (`pragma.conf.ts#colophon`),
    // not authored code: the collector must render the fork's declaration
    // under the fork's own name. This is also where the FALLBACK is pinned —
    // the toolchain's own section prints when no pack tells a domain story,
    // and a fork with no packs is the distribution that has none.
    // `kind: "pragma"` is asserted AS the literal:
    // it is the frozen JSON discriminant every distribution serves (wire
    // compatibility, like the resource scheme), deliberately NOT derived.
    process.env.XDG_CONFIG_HOME = mkdtempSync(join(tmpdir(), "identity-"));
    const { collectColophon } = await import(
      "./capabilities/colophon/collectColophon.js"
    );
    const { bootRuntime } = await import("./kernel/runtime/boot.js");

    const runtime = bootRuntime(
      { llm: false, autoLlm: false, format: "plain", verbose: false },
      mkdtempSync(join(tmpdir(), "identity-colophon-")),
    );
    const { sections } = await collectColophon(runtime);

    expect(sections).toHaveLength(1);
    const own = sections[0];
    expect(own?.kind).toBe("pragma");
    expect(own?.title).toBe("orchard");
    expect(own?.markdown).toBe("Made by the kitchen, one dish at a time.");
    expect(own?.summary).toBe("Kitchen-made.");
    expect(own?.source).toBe("built-in");
    for (const text of [own?.title, own?.markdown, own?.summary]) {
      expect(text).not.toMatch(THIS_DISTRIBUTION);
    }
  });

  it("owns its own on-disk skills namespace", async () => {
    // Config, state and cache were namespaced by the bin name; the SKILLS roots
    // were not. Two distributions installed side by side therefore shared one
    // `$XDG_DATA_HOME/pragma/skills` and one `<cwd>/.pragma/skills`, so a fork
    // read the other's skills and could not install its own without collision.
    process.env.XDG_DATA_HOME = join(tmpdir(), "identity-data");
    const { skillRoots, installedSkillsDir, bundledSkillsDir } = await import(
      "./capabilities/skill/discover.js"
    );
    expect(installedSkillsDir().endsWith(join("orchard", "skills"))).toBe(true);
    // The two roots that live on SHARED ground — the user's data home and the
    // user's repository — are the ones a fork must namespace.
    const namespaced = [
      join("/work", ".orchard", "skills"),
      installedSkillsDir(),
    ];
    // The bundled snapshot is the third, and it is deliberately NOT namespaced
    // by the bin name: it is the distribution's OWN package directory, which is
    // already private to the install. A fork is a different package and ships
    // its own `bundled-skills/`, so there is no shared ground to collide on —
    // and it is exempt from the check below for exactly that reason, since the
    // path this repository's package sits at necessarily says "pragma".
    expect(bundledSkillsDir()).toBeDefined();
    expect(skillRoots("/work")).toEqual([...namespaced, bundledSkillsDir()]);
    for (const root of namespaced) {
      expect(root).not.toMatch(THIS_DISTRIBUTION);
    }
  });

  it("boots from no snapshot when the fork ships none", async () => {
    // A distribution without `embedded` must never be answered by another
    // distribution's graph: a fresh install with no built pack is unavailable,
    // and the snapshot's arms read as empty rather than throwing.
    const { resolveSources } = await import(
      "./kernel/runtime/resolveSources.js"
    );
    const { activeStories } = await import(
      "./kernel/runtime/graphpack/stories.js"
    );
    const { readPackIndex } = await import(
      "./kernel/completion/entitySource.js"
    );
    const decision = resolveSources(
      { origins: { packs: "default" } } as never,
      mkdtempSync(join(tmpdir(), "identity-boot-")),
    );
    expect(decision.kind).toBe("unavailable");
    expect(activeStories({ kind: "embedded" })).toEqual([]);
    expect(await readPackIndex({ kind: "embedded" })).toBeUndefined();
  });

  it("introduces its MCP server on the wire under the fork's name", async () => {
    // The wire half of the identity rule the covenant records
    // (mcpSurface.serverInfo): serverInfo PROJECTS — name from the declared
    // distribution, version from the package. Asserted through a real
    // initialize handshake (in-memory transport), not on the constant, so a
    // hardcoded serverInfo in buildServer would fail here even while
    // MCP_SERVER_NAME projects correctly.
    const { projectMcp } = await import("./testing/helpers/projectMcp.js");
    const { VERSION } = await import("./constants.js");

    const mcp = await projectMcp([]);
    const wire = mcp.serverInfo();
    await mcp.cleanup();

    expect(wire).toEqual({ name: "orchard", version: VERSION });
    expect(wire?.name).not.toMatch(THIS_DISTRIBUTION);
  });

  it("registers an MCP server entry the fork's own binary answers to", async () => {
    // The entry `setup mcp` writes is what a harness later EXECUTES. It was
    // hardcoded while the key it is stored under derived from the same
    // identity, so a fork registered a `orchard` server that ran `pragma` —
    // and `doctor`'s `MCP configured` check, which re-derived the key by hand,
    // could never see its own registration.
    const { pragmaMcpEntry } = await import(
      "./capabilities/setup/operations/setupMcp.js"
    );
    expect(pragmaMcpEntry("/work", "project")).toEqual({
      command: "orchard",
      args: ["mcp", "serve"],
      cwd: "/work",
    });
    // The global scope omits `cwd` (a per-user server is not project-pinned)
    // but still runs the fork's own binary.
    expect(pragmaMcpEntry("/work", "global")).toEqual({
      command: "orchard",
      args: ["mcp", "serve"],
    });
  });

  it("generates a reference that never names this distribution", async () => {
    // `docs/reference/` is the surface this package PUBLISHES as machine-derived
    // truth, so it is the surface a fork's rename must reach in full. Every
    // command a page quotes, every page title and every prose mention is
    // composed from `BIN_NAME`. The failure names `page: line`, so it is a
    // worklist and not just a count.
    //
    // ONE exemption, the same one the MCP orientation case above makes and for
    // the same reason: the `pragma:` resource scheme is covenant-frozen PROTOCOL
    // identity (`surface.v2.json`), inherited by a fork along with the
    // `pragma/box`, `pragma/instanceCount` and `pragma/type` `_meta` keys it
    // travels with, and `tools.md` reports it truthfully. Masked from the
    // emitted surface, not by a literal, so a leak the kernel authored itself
    // still fails here.
    const { emitReference } = await import("./kernel/spec/emitReference.js");
    const { emitSurface } = await import("./kernel/spec/emitSurface.js");
    const { capabilities } = await import("./capabilities/index.js");

    const { resources } = emitSurface(capabilities).mcpSurface;
    expect(resources.length).toBeGreaterThan(0);
    const unmask = (line: string): string =>
      resources.reduce((text, template) => text.replace(template, ""), line);

    const offenders: string[] = [];
    for (const [page, content] of emitReference(capabilities)) {
      for (const line of content.split("\n")) {
        if (THIS_NAME.test(unmask(line))) offenders.push(`${page}: ${line}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("reads the graph with the fork's declared terms, not this distribution's", async () => {
    // The couplings this tranche removed were all hardcoded terms, and a
    // hardcoded term still passes every other test in this suite: the fixtures
    // on both sides would simply agree. So capture what the readers EMIT.
    const { DEFAULT_PREFIX_MAP } = await import("./kernel/render/prefixes.js");
    const { VOCABULARY } = await import("./kernel/vocabulary.js");
    const { readPrompts } = await import(
      "./kernel/project/mcp/prompts/source.js"
    );

    // The display/expansion map: the fork's namespaces, none of ours, and the
    // W3C half the kernel owns unchanged.
    expect(DEFAULT_PREFIX_MAP.orc).toBe("https://example.invalid/orchard/");
    expect(DEFAULT_PREFIX_MAP.ds).toBeUndefined();
    expect(DEFAULT_PREFIX_MAP.rdfs).toBe(
      "http://www.w3.org/2000/01/rdf-schema#",
    );

    // The tier noun is no longer code AT ALL (L-OPEN-9): both its verbs are a
    // story the distribution declares, so a fork writes its own terms into the
    // declaration directly and there is nothing left in the kernel for a
    // hardcoded tier term to hide in. `distribution.test.ts` holds this
    // distribution's declaration coherent with the vocabulary. What the KERNEL
    // still reads domain terms with is the vocabulary projection (the index
    // builder interpolates `VOCABULARY.altName`) and the prompts reader —
    // captured below.
    expect(VOCABULARY.altName).toBe("orc:name");

    // The generated prompt read, captured off a stub facade.
    const queries: string[] = [];
    const recorder = {
      query: {
        sparql: (query: string) => {
          queries.push(query);
          return Promise.resolve({ type: "select", bindings: [] });
        },
      },
    } as never;

    await expect(readPrompts(recorder)).resolves.toEqual([]);

    const emitted = queries.join("\n");
    expect(emitted).toContain("orc:Prompt");
    expect(emitted).toContain("orc:promptBody");
    expect(emitted).not.toMatch(THIS_DISTRIBUTION);
  });
});
