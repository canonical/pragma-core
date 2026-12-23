/**
 * `create` over pragma's shipped generators: their real generation and
 * stamp, their aliases and carried assets, the jail bound to their output
 * params, and the projection-fidelity guard (the committed generated surface
 * vs the live generators). The machinery behind them — the preview, undo,
 * jail tiers, lazy loading — is prism's, tested there on the example
 * distribution's generators.
 */

import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { GlobalFlags } from "@canonical/prism-cli/testing";
import {
  bootRuntime,
  CREATE_BINDINGS,
  CREATE_SURFACE,
  createModule,
  createVerbs,
  executeVerb,
  type MutationFlags,
} from "@canonical/prism-cli/testing";
import { describe, expect, it } from "vitest";

const FLAGS: GlobalFlags = {
  llm: false,
  autoLlm: false,
  format: "plain",
  verbose: false,
};
const JSON_FLAGS: GlobalFlags = { ...FLAGS, format: "json" };
const YES: MutationFlags = { dryRun: false, undo: false, yes: true };
const freshCwd = (): string => mkdtempSync(join(tmpdir(), "pragma-create-"));

function requireDefined<T>(value: T | undefined, label: string): T {
  if (value === undefined) {
    throw new Error(`expected ${label} to be declared`);
  }
  return value;
}

const declaredCreateModule = requireDefined(createModule, "createModule");
const componentVerb = requireDefined(
  createVerbs.component,
  "createVerbs.component",
);
const packageVerb = requireDefined(createVerbs.package, "createVerbs.package");
const applicationVerb = requireDefined(
  createVerbs.application,
  "createVerbs.application",
);

/** Run a create verb inside `dir` (relative generator paths resolve there). */
async function runIn(
  dir: string,
  params: Record<string, unknown>,
  mutation: MutationFlags = YES,
  verb = componentVerb,
  flags: GlobalFlags = FLAGS,
) {
  const prev = process.cwd();
  process.chdir(dir);
  try {
    return await executeVerb(verb, params, mutation, bootRuntime(flags, dir));
  } finally {
    process.chdir(prev);
  }
}

/**
 * The described-effect rows of a `--format json` dry run.
 *
 * The plain preview renders through summon's shared effect formatter, so
 * `describeEffect`'s `Write file: <path> (N bytes)` spelling lives on the
 * JSON surface.
 */
const jsonPlan = (stdout: string | undefined): string[] =>
  (JSON.parse(stdout ?? "{}").data as { plan: string[] }).plan;

const walk = (dir: string, base = ""): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walk(join(dir, e.name), join(base, e.name))
      : [join(base, e.name)],
  );

describe("create — real generation + stamp", () => {
  it("scaffolds a component and stamps generated files", async () => {
    const dir = freshCwd();
    const outcome = await runIn(dir, {
      framework: "react",
      componentPath: "src/components/Widget",
      withStyles: true,
      withStories: false,
      withSsrTests: false,
    });
    expect(outcome.exitCode).toBe(0);
    const main = join(dir, "src/components/Widget/Widget.tsx");
    expect(existsSync(main)).toBe(true);
    // The stamp version tracks the released generator version (a walk-up of
    // its own manifest), so pin the shape, not a frozen number.
    expect(readFileSync(main, "utf-8").split("\n")[0]).toMatch(
      /^\/\/ Scaffolded by @canonical\/summon-component:react v\d+\.\d+\.\d+/,
    );
    // Explicit timeout, like the package's other real-run gates: this drives a
    // full generator run (~2.4s idle), and under a contended CI matrix the 5s
    // vitest default fails it on load, not on a defect — both build-matrix
    // legs timed out at 5000ms on a run whose import phase alone took 88s.
  }, 60_000);

  it("scaffolds a Svelte library when --framework=svelte", async () => {
    const dir = freshCwd();
    const outcome = await runIn(
      dir,
      {
        name: "@canonical/my-ui",
        type: "library",
        description: "",
        framework: "svelte",
        withStorybook: false,
        withCli: false,
        withPrTemplate: false,
        runInstall: false,
      },
      { dryRun: false, undo: false, yes: true },
      packageVerb,
    );

    expect(outcome.exitCode).toBe(0);
    expect(existsSync(join(dir, "my-ui/svelte.config.js"))).toBe(true);
    expect(existsSync(join(dir, "my-ui/src/lib/Example/Example.svelte"))).toBe(
      true,
    );
  }, 60_000);

  it("keeps --with-react working as a deprecated alias and reports the warning", async () => {
    const dir = freshCwd();
    const outcome = await runIn(
      dir,
      {
        name: "@canonical/my-ui",
        type: "library",
        description: "",
        framework: "none",
        withReact: true,
        withStorybook: false,
        withCli: false,
        withPrTemplate: false,
        runInstall: false,
      },
      YES,
      packageVerb,
      JSON_FLAGS,
    );

    expect(outcome.exitCode).toBe(0);
    expect(existsSync(join(dir, "my-ui/src/Example/Example.tsx"))).toBe(true);
    const data = JSON.parse(outcome.stdout ?? "{}").data as {
      answers: { framework: string };
      warnings: string[];
    };
    expect(data.answers.framework).toBe("react");
    expect(data.warnings.join("\n")).toContain("--with-react is deprecated");
  }, 60_000);

  it("application --dry-run renders carried assets as WRITES — no Copy rows (§L item 6)", async () => {
    // copy()→rawFile() reclassified ~62 carried assets from CopyFile to
    // verbatim WriteFile, changing every dry-run/--llm/json plan row from
    // `Copy file: <src> → <dest>` to `Write file: <dest> (N bytes)`. That is
    // a DELIBERATE observable change (PLAN §L); this literal pin keeps both
    // an accidental reversion and a silent re-rendering visible.
    //
    // Read off `--format json`. The pin is the same literal it always was —
    // only the surface it is read from moved, because the plain preview now
    // renders through summon's effect formatter while the JSON `plan` array
    // stays the `describeEffect` strings it has always carried.
    const dir = freshCwd();
    const prev = process.cwd();
    process.chdir(dir);
    let outcome: Awaited<ReturnType<typeof executeVerb>>;
    try {
      outcome = await executeVerb(
        applicationVerb,
        { appPath: "my-app", runInstall: false },
        { dryRun: true, undo: false, yes: false },
        bootRuntime(JSON_FLAGS, dir),
      );
    } finally {
      process.chdir(prev);
    }
    expect(outcome.exitCode).toBe(0);
    const plan = jsonPlan(outcome.stdout).join("\n");
    // A known carried (formerly copied) asset plans as a write…
    expect(plan).toMatch(
      /^Write file: my-app\/\.storybook\/preview\.ts \(\d+ bytes\)$/m,
    );
    // …and no plan row renders as a copy anywhere.
    expect(plan).not.toContain("Copy file:");
    expect(walk(dir)).toEqual([]); // still a dry run
  }, 60_000);

  it("application/react: a symlink escape lands in the jail — PATH_PARAM.application is pinned", async () => {
    const root = freshCwd();
    const outside = freshCwd();
    symlinkSync(outside, join(root, "link"));
    // `link/app` passes `validateAppPath` (relative, no `..`); only the
    // jail's realpath check — bound to `appPath` via PATH_PARAM — refuses.
    await expect(
      runIn(root, { appPath: "link/app" }, YES, applicationVerb),
    ).rejects.toMatchObject({
      name: "PragmaError",
      code: "INVALID_INPUT",
      message: 'Invalid appPath "link/app".',
      recovery: { message: "The path resolves outside the workspace." },
    });
    expect(walk(outside)).toEqual([]);
  });
});

describe("projection fidelity — the committed surface IS the live generators (PROTECTED)", () => {
  // createSurface.generated.ts is what the params, the mount, completion, and
  // the MCP schemas derive from. This test loads the LIVE generators
  // (test-only — production paths never do) and asserts the committed
  // projection deep-equals them, so drift fails the build in the same run
  // that regenerating (`bun run scripts/build.ts`) fixes. The bytes read
  // here are the bytes git holds: the gate's own build runs this codegen in
  // CHECK mode (PRAGMA_BUILD_SKIP_DOCS=1 in scripts/build.ts), failing on a
  // stale committed module instead of rewriting it before workers start.

  it("every committed entry deep-equals projectGenerator over the live generator", async () => {
    const [{ projectGenerator }, { pickGenerator }] = await Promise.all([
      import("@canonical/summon-core/projection"),
      import("@canonical/prism-cli/testing"),
    ]);
    const declaredPaths = CREATE_BINDINGS.flatMap((binding) => binding.paths);
    expect(Object.keys(CREATE_SURFACE).sort()).toEqual(
      [...declaredPaths].sort(),
    );
    for (const commandPath of declaredPaths) {
      expect(
        projectGenerator(
          commandPath.split("/"),
          await pickGenerator(commandPath),
        ),
        `projection drift for ${commandPath} — rerun scripts/build.ts`,
      ).toEqual(CREATE_SURFACE[commandPath]);
    }
  });

  it("every declared positional path prompt validates `..`/absolute escapes — the claim in pathJail.ts and contract §3, enforced", async () => {
    // pathJail.ts and §3 state as FACT that the prompts' own validators
    // reject absolute/`..` uniformly across the declared path prompts — in
    // BOTH hosts, upstream of pragma's jail. Summon has no jail at all, so
    // a positional path prompt landing WITHOUT a validate silently reopens
    // the round-9 escape (summon scaffolds outside the invocation cwd,
    // exit 0) with every suite green. This cell ties the claim to the
    // DECLARATION: every `positional: true` text prompt on the declared
    // bindings' live generators must reject both escape classes.
    const { pickGenerator } = await import("@canonical/prism-cli/testing");
    const declaredPaths = CREATE_BINDINGS.flatMap((binding) => binding.paths);
    const audited: string[] = [];
    for (const commandPath of declaredPaths) {
      for (const prompt of (await pickGenerator(commandPath)).prompts) {
        if (prompt.positional !== true || prompt.type !== "text") continue;
        audited.push(`${commandPath}:${prompt.name}`);
        expect(
          prompt.validate,
          `${commandPath}'s ${prompt.name} declares no validate — the shared escape tier is gone for it`,
        ).toBeDefined();
        // PascalCase-SAFE vectors, asserted on the message CONTENT. The
        // original "../x"/"/abs/x" were refused by component's CASING rule
        // alone (basename "x"), so deleting both escape branches kept the
        // three componentPath rows green (round-11 F1, proven live). "../X"
        // and "/abs/X" pass every name rule, and the `..`/"absolute"
        // substring pins WHICH rule refused — a rejection from another tier
        // (or an accepting `true`) reddens the row either way.
        expect(
          prompt.validate?.("../X"),
          `${commandPath}'s ${prompt.name} does not refuse a \`..\` escape with the escape tier's message`,
        ).toContain("..");
        expect(
          prompt.validate?.("/abs/X"),
          `${commandPath}'s ${prompt.name} does not refuse an absolute path with the escape tier's message`,
        ).toContain("absolute");
      }
    }
    // The audited set, pinned: a NEW positional path prompt must join this
    // list (and pass the vectors above) — deliberate, like the conformance
    // matrix's declaration-completeness, so scope-shrink is visible too.
    expect(audited.sort()).toEqual([
      "application/react:appPath",
      "application/svelte:appPath",
      "component/lit:componentPath",
      "component/react:componentPath",
      "component/svelte:componentPath",
      "context:contextPath",
      "desk:deskPath",
      "page:pagePath",
      "playground:playgroundPath",
    ]);
  });

  it("component params are the FRAMEWORK UNION of the declared leaves", () => {
    const params = componentVerb.params;
    const names = params.map((p) => p.name);
    // First-seen order over declared framework order, positional enum first.
    expect(names).toEqual([
      "framework",
      "componentPath",
      "withStyles",
      "withStories",
      "withSsrTests",
      "useTsStories",
    ]);

    // A prompt whose default DIFFERS across frameworks (componentPath:
    // src/components/… on react vs src/lib/components/… on svelte/lit)
    // omits its default and stays optional.
    const componentPath = params.find((p) => p.name === "componentPath") as
      | Record<string, unknown>
      | undefined;
    expect(componentPath).toMatchObject({
      kind: "string",
      positional: true,
      required: false,
      complete: { kind: "files" },
    });
    expect(componentPath?.default).toBeUndefined();

    // A prompt identical across all frameworks keeps its default.
    expect(params.find((p) => p.name === "withStyles")).toMatchObject({
      kind: "boolean",
      default: true,
    });

    // A prompt not present on EVERY framework names its frameworks in the doc.
    expect(params.find((p) => p.name === "withSsrTests")?.doc).toContain(
      "(frameworks: react, svelte)",
    );
    expect(params.find((p) => p.name === "useTsStories")?.doc).toContain(
      "(frameworks: svelte)",
    );
    // …and a universal one does not.
    expect(params.find((p) => p.name === "withStories")?.doc).not.toContain(
      "frameworks:",
    );
  });

  it("the framework enum DERIVES from the declared tree segments: required, positional, no default", () => {
    const framework = componentVerb.params.find(
      (p) => p.name === "framework",
    ) as Record<string, unknown> | undefined;
    expect(framework).toMatchObject({
      kind: "enum",
      required: true,
      positional: true,
      values: (
        CREATE_BINDINGS.find((b) => b.noun === "component")?.paths ?? []
      ).map((path) => path.split("/")[1]),
    });
    // Summon has no default framework; neither does the projection of it.
    expect(framework?.default).toBeUndefined();
  });

  it("package and application params are the projected prompts VERBATIM (no aliases, no overrides)", () => {
    expect(packageVerb.params.map((p) => p.name)).toEqual([
      "name",
      "type",
      "description",
      "framework",
      "withReact",
      "withStorybook",
      "withCli",
      "withPrTemplate",
      "runInstall",
    ]);
    // The prompt names ARE the param names (the flag TOKENS are
    // buildOptionInfo's registered forms). withReact stays as the one
    // deprecated compatibility prompt; ssr/router are gone WITH their
    // prompts (always-on facts whose only explicit spelling the generator's
    // old guard rejected).
    expect(applicationVerb.params.map((p) => p.name)).toEqual([
      "framework",
      "appPath",
      "forms",
      "appShell",
      "intl",
      "rendering",
      "server",
      "relay",
      "demo",
      "runInstall",
    ]);
    // The generators' own default governs: install is ON unless --no-run-install.
    expect(
      packageVerb.params.find((p) => p.name === "runInstall"),
    ).toMatchObject({ kind: "boolean", default: true });
    expect(
      applicationVerb.params.find((p) => p.name === "runInstall"),
    ).toMatchObject({ kind: "boolean", default: true });
    // The package type enum still carries its load-bearing choices.
    expect(packageVerb.params.find((p) => p.name === "type")).toMatchObject({
      kind: "enum",
      values: ["tool-ts", "library", "css"],
      default: "tool-ts",
    });
  });
});

describe("declared generator bindings (PROTECTED)", () => {
  // CREATE_GENERATORS is the one place the create surface's generator facts are
  // written down. What is checkable against something outside itself — the live
  // generator maps — is checked here.

  it("every declared path resolves to a generator whose meta.name IS the path", async () => {
    const { pickGenerator } = await import("@canonical/prism-cli/testing");
    // `meta.name` is the generator's OWN identity, so a swapped path or a
    // path the map does not carry turns this red — which `toBeDefined()`
    // on a non-nullable return could not.
    for (const binding of CREATE_BINDINGS) {
      for (const commandPath of binding.paths) {
        expect((await pickGenerator(commandPath)).meta.name).toBe(commandPath);
      }
    }
  });

  it("no binding publishes an availability caveat — every one runs everywhere", () => {
    // The PRA-14 gate is superseded: every generator's templates are reachable
    // from a published install (shippedCreate.subprocess.test.ts proves all
    // three byte-for-byte), so no verb may reintroduce the "Source-run only."
    // marker or an UNSUPPORTED doc. Publishing one would now be a false
    // statement to every agent enumerating the tools.
    for (const verb of declaredCreateModule.verbs) {
      expect(verb.summary).not.toContain("Source-run only.");
      expect(verb.doc ?? "").not.toContain("UNSUPPORTED");
    }
  });

  it("the framework enum offers the declared segments — non-empty, and NO default", () => {
    const framework = componentVerb.params.find((p) => p.name === "framework");
    // A `values: []` enum would leave every `create component <framework>`
    // rejected — the hazard this names. (That every value resolves is the
    // test above; the derivation shape is pinned in the projection describe.)
    expect(framework?.kind).toBe("enum");
    if (framework === undefined || framework.kind !== "enum") {
      throw new Error("expected an enum framework param");
    }
    expect(framework.values.length).toBeGreaterThan(0);
    expect(framework.default).toBeUndefined();
  });

  it("create surfaces exactly the six declared nouns", () => {
    // A LITERAL surface pin, deliberately not derived from CREATE_GENERATORS:
    // surfacing a noun also needs a hand-written prompt mirror, path param and
    // examples in create.verb.ts, so the surface is a deliberate SUBSET of what
    // the declared packages ship (`@canonical/summon-application` also ships
    // `domain` and `wrapper`). Pinning OUR seven nouns rather than any
    // third-party package's generator list keeps an upstream release from
    // turning this red.
    expect(declaredCreateModule.verbs.map((v) => v.path[1])).toEqual([
      "component",
      "package",
      "playground",
      "desk",
      "context",
      "application",
      "page",
    ]);
  });
});
