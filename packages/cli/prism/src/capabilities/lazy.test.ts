import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * Walk the *static* import graph from an entry file, following relative
 * `... from "./x.js"` and bare `import "./x.js"` specifiers (mapping `.js` back
 * to `.ts`). Dynamic `import("./x.js")` calls use no `from`, so they are not
 * followed — which is exactly the boundary the lazy-dispatch invariant relies
 * on. This is the module-graph probe the brief calls for.
 */
function staticImportGraph(
  entry: string,
  seen = new Set<string>(),
): Set<string> {
  if (seen.has(entry) || !existsSync(entry)) return seen;
  seen.add(entry);
  const source = readFileSync(entry, "utf-8");
  const fromRe = /\bfrom\s*["']([^"']+)["']/g;
  const bareRe = /(?:^|\n)\s*import\s+["']([^"']+)["']/g;
  for (const match of [
    ...source.matchAll(fromRe),
    ...source.matchAll(bareRe),
  ]) {
    const spec = match[1];
    if (!spec?.startsWith(".")) continue;
    staticImportGraph(
      resolve(dirname(entry), spec.replace(/\.js$/, ".ts")),
      seen,
    );
  }
  return seen;
}

const here = dirname(fileURLToPath(import.meta.url));

/** The ke-graphql subpath the storeless graph may import. */
const NAMING = "@canonical/ke-graphql/naming";

/** A static `from "x"` or bare `import "x"` specifier. */
const IMPORT_SPECIFIER = /(?:\bfrom|(?:^|\n)\s*import)\s*["']([^"']+)["']/g;

/**
 * Walk the static import graph of a served module (the emitted `.js` a package
 * export points at), following relative specifiers as written.
 */
function servedImportGraph(
  entry: string,
  seen = new Set<string>(),
): Set<string> {
  if (seen.has(entry) || !existsSync(entry)) return seen;
  seen.add(entry);
  for (const match of readFileSync(entry, "utf-8").matchAll(IMPORT_SPECIFIER)) {
    const spec = match[1] as string;
    if (spec.startsWith("."))
      servedImportGraph(resolve(dirname(entry), spec), seen);
  }
  return seen;
}
const has = (graph: Set<string>, suffix: string): boolean =>
  [...graph].some((file) => file.endsWith(suffix));

describe("lazy dispatch — module-graph probe (PROTECTED)", () => {
  it("importing capabilities/index pulls no verb run body or config reader", () => {
    const graph = staticImportGraph(resolve(here, "index.ts"));

    // Spec + formatter modules are statically reachable...
    expect(has(graph, "info/info.render.ts")).toBe(true);
    expect(has(graph, "config/show.render.ts")).toBe(true);

    // ...but run bodies and the config LAYER stay behind the dynamic boundary:
    // no reader, no defaults layer, no zod schema. The distribution REGISTRY
    // is on the graph — `constants.ts` projects the program's identity from
    // it, `render/prefixes.ts` its domain namespaces and `kernel/vocabulary.ts`
    // its domain terms — which is safe only because it is inert (pinned
    // below). The distribution's own file is not: the entry hands it over.
    expect(has(graph, "info/collectInfo.ts")).toBe(false);
    expect(has(graph, "config/collectConfigShow.ts")).toBe(false);
    // `graph connect`'s traversal AND the relation index it walks. The index is
    // one scan of every edge in the store — a measured ~460 ms on the shipped
    // pack — so a process that never asks a connect question must not even load
    // the module that could build it, let alone build it.
    expect(has(graph, "graph/runConnect.ts")).toBe(false);
    expect(has(graph, "graph/relationIndex.ts")).toBe(false);
    expect(has(graph, "kernel/config/readConfig.ts")).toBe(false);
    expect(has(graph, "kernel/config/defaults.ts")).toBe(false);
    expect(has(graph, "kernel/config/schema.ts")).toBe(false);
    expect(has(graph, "kernel/distribution/registry.ts")).toBe(true);
    expect(has(graph, "prism.conf.ts")).toBe(false);
  });

  it("the distribution registry is inert — it imports nothing that runs", () => {
    const registry = resolve(here, "../kernel/distribution/registry.ts");
    const graph = [...staticImportGraph(registry)];
    for (const file of graph) {
      expect(readFileSync(file, "utf-8"), file).not.toMatch(
        /^import (?!type\b)/m,
      );
    }
    const pkgRoot = resolve(here, "../..");
    expect(graph.map((f) => relative(pkgRoot, f)).sort()).toEqual([
      "src/kernel/config/types.ts",
      "src/kernel/distribution/registry.ts",
      "src/kernel/distribution/types.ts",
      "src/kernel/packs/types.ts",
    ]);
  });

  it("the distribution config is inert data — it imports nothing that runs", () => {
    const conf = resolve(here, "../../prism.conf.ts");
    const pkgRoot = resolve(here, "../..");
    // The graph walker follows `from "…"` textually and cannot tell an
    // `import type` from a value import, so the type-only `config/types.ts`
    // and `packs/types.ts` show up here even though nothing of either survives
    // compilation. Assert that NO file on the graph has a value import — not
    // just the conf. That is the claim in the title, and it is what keeps
    // `--help`/`__complete`/`--version` free of module-init work when another
    // lane or a fork edits any of these three (`packs/types.ts` in particular
    // is the grammar that type-checks the declared stories, and its own
    // docblock promises it stays zod-free BECAUSE it lands here).
    const graph = [...staticImportGraph(conf)];
    // The conf's own value import is DATA: its `package.json`. Every other
    // file on the graph imports types only.
    const data = /^import (?!type\b).*from "\.\/package\.json"/;
    for (const file of graph) {
      const valueImports = readFileSync(file, "utf-8")
        .split("\n")
        .filter((line) => /^import (?!type\b)/.test(line))
        .filter((line) => !(file === conf && data.test(line)));
      expect(valueImports, file).toEqual([]);
    }
    // The enumeration is exact, not a subset: a type import from a module that
    // itself imports something grows this list and fails here.
    expect(graph.map((f) => relative(pkgRoot, f)).sort()).toEqual([
      "package.json",
      "prism.conf.ts",
      "src/kernel/config/types.ts",
      "src/kernel/distribution/types.ts",
      "src/kernel/packs/types.ts",
    ]);
  });

  it("the dispatch path never reaches the embedded n-quads module (PROTECTED)", () => {
    // `activeStories` reads the pack's carried stories from their OWN generated
    // module rather than through `graphpack/embedded.ts`, which reaches the
    // ~2.1 MB `pack.generated.ts` (dynamically since the manifest split, but
    // this path must not reach it at all). Restoring that edge costs a
    // measured +23 ms on EVERY dispatched command, and the whole test suite
    // passes with it restored — the split is prose in three docblocks and
    // nothing else. This is the constraint those docblocks describe.
    for (const entry of [
      "../kernel/packs/collect.ts",
      "../kernel/runtime/graphpack/stories.ts",
      "../kernel/runtime/resolveSources.ts",
    ]) {
      const graph = staticImportGraph(resolve(here, entry));
      expect(has(graph, "embedded/pack.generated.ts"), entry).toBe(false);
      expect(has(graph, "graphpack/embedded.ts"), entry).toBe(false);
    }
  });

  it("`embedded.ts` itself never statically imports the payload (PROTECTED)", () => {
    // The store-boot path DOES go through `graphpack/embedded.ts`, so the test
    // above cannot cover it. `materializeEmbeddedPack` reads the manifest to
    // name the cache directory and then returns early when the pack is already
    // there — the common case — so a static import of `pack.generated.ts` would
    // parse ~2.1 MB of n-quads to reach that return, on every boot.
    //
    // Restoring `import { dataNq } from "./embedded/pack.generated.js"` at
    // module scope costs a measured ~370 ms per CLI invocation on a
    // 30,340-triple pack, and every other test still passes. This is the only
    // thing standing between that edit and a silent regression.
    for (const entry of [
      "../kernel/runtime/graphpack/embedded.ts",
      "../kernel/runtime/loadSession.ts",
    ]) {
      const graph = staticImportGraph(resolve(here, entry));
      expect(has(graph, "embedded/pack.generated.ts"), entry).toBe(false);
    }
  });

  it("the help path (buildProgram) imports no zod schema module", () => {
    const graph = staticImportGraph(
      resolve(here, "../kernel/project/cli/buildProgram.ts"),
    );
    expect(has(graph, "kernel/config/schema.ts")).toBe(false);
    expect(has(graph, "kernel/spec/validate.ts")).toBe(false);
  });

  // The store code (ke / ke-graphql / oxigraph) AND @canonical/harnesses (the
  // harness detector doctor/setup reach only behind a dynamic import) must be
  // dynamic-import-only: no file statically reachable from capabilities/index
  // may `import … from` any of them, so building the command tree — or the
  // __complete fast path — never loads the WASM runtime or the harness scan.
  // Dynamic `import("…")` (used by the lazy store + setup ops) has no `from`,
  // so it is allowed.
  it("capabilities/index pulls no ke/ke-graphql/oxigraph/harnesses into the static graph (PROTECTED)", () => {
    const heavy = [
      "@canonical/ke",
      "@canonical/ke/node",
      "@canonical/ke/web",
      "@canonical/ke-graphql",
      "oxigraph",
      "@canonical/harnesses",
    ];
    const graph = staticImportGraph(resolve(here, "index.ts"));
    for (const file of graph) {
      const source = readFileSync(file, "utf-8");
      for (const pkg of heavy) {
        const escaped = pkg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        // `from "pkg"` and a bare side-effect `import "pkg"`; a dynamic
        // `import("pkg")` has a parenthesis and is allowed.
        const staticImport = new RegExp(
          `(?:from|\\bimport)\\s*["']${escaped}["']`,
        );
        expect(
          staticImport.test(source),
          `${file} statically imports ${pkg}`,
        ).toBe(false);
      }
    }
  });

  // The one ke-graphql entry the static graph may reach is the `naming`
  // subpath: pure string functions the lookup-document generator shares with
  // the compiler, so a derived field name is the name the schema has. It
  // loads no compiler, store or WASM, so it keeps the fast paths light.
  it("capabilities/index reaches ke-graphql only through its naming subpath (PROTECTED)", () => {
    const graph = staticImportGraph(resolve(here, "index.ts"));
    const specifiers = new Set<string>();
    for (const file of graph) {
      const source = readFileSync(file, "utf-8");
      for (const match of source.matchAll(
        /(?:from|\bimport)\s*["'](@canonical\/ke-graphql[^"']*)["']/g,
      )) {
        specifiers.add(match[1] as string);
      }
    }
    expect([...specifiers].filter((s) => s !== NAMING)).toEqual([]);
  });

  // That subpath stays light only while its own module graph does: walked
  // through the files the package actually serves (its built `dist`, which is
  // what the export resolves to), it must reach no module of the package
  // outside `naming/`, and no other package at all. A `dist` older than the
  // source it was built from would prove nothing, so that fails first.
  it("the naming subpath reaches no other module of ke-graphql (PROTECTED)", () => {
    const entry = fileURLToPath(import.meta.resolve(NAMING));
    const packageRoot = entry.slice(0, entry.lastIndexOf("/dist/"));
    const sourceDir = resolve(packageRoot, "src/naming");
    if (existsSync(sourceDir)) {
      const stale = readdirSync(sourceDir)
        .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
        .filter((name) => {
          const built = resolve(dirname(entry), name.replace(/\.ts$/, ".js"));
          return (
            !existsSync(built) ||
            statSync(built).mtimeMs < statSync(resolve(sourceDir, name)).mtimeMs
          );
        });
      expect(
        stale,
        "ke-graphql's dist is older than src/naming: run `bun run build` in packages/engine/ke-graphql",
      ).toEqual([]);
    }
    const graph = servedImportGraph(entry);
    const root = dirname(entry);
    // The barrel and the rules it re-exports: the walk followed the barrel.
    expect(graph.size).toBeGreaterThan(1);
    expect([...graph].filter((file) => !file.startsWith(`${root}/`))).toEqual(
      [],
    );
    const bare = [...graph].flatMap((file) =>
      [...readFileSync(file, "utf-8").matchAll(IMPORT_SPECIFIER)]
        .map((match) => match[1] as string)
        .filter((spec) => !spec.startsWith(".")),
    );
    expect(bare).toEqual([]);
  });

  // The create surface's registration machinery — summon-core's projection
  // helpers, its Commander adapter, and Commander itself — must stay behind
  // the mount's dynamic import: `--help` and `__complete` both import this
  // barrel and neither registers a single create command, so an eager edge
  // here taxes every fast-path spawn for work only a dispatched `create`
  // invocation performs. The registered flag/positional spellings the fast
  // paths DO need (completion tokens, reference syntax) are baked into
  // `createSurface.generated.ts` at build time, so nothing on this graph has
  // to call the projection to learn them. Type-only imports are allowed —
  // they are erased — which is why this walks import STATEMENTS rather than
  // grepping for the specifier.
  it("capabilities/index pulls no summon-core projection, adapter, or commander value import (PROTECTED)", () => {
    const banned = [/^@canonical\/summon-core\/projection/, /^commander$/];
    const graph = staticImportGraph(resolve(here, "index.ts"));
    const pkgRoot = resolve(here, "..", "..");
    // Anchored to line start so the word "import" inside a docblock cannot
    // open a match that swallows prose down to the next real specifier.
    const importRe = /^import\s+([^;]*?)from\s*["']([^"']+)["']/gm;
    const offenders: string[] = [];
    for (const file of graph) {
      const source = readFileSync(file, "utf-8");
      for (const match of source.matchAll(importRe)) {
        const clause = match[1] as string;
        const specifier = match[2] as string;
        if (!banned.some((re) => re.test(specifier))) continue;
        if (/^type\s/.test(clause.trim())) continue;
        offenders.push(`${relative(pkgRoot, file)} → ${specifier}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("NO module on that graph statically imports zod (PROTECTED)", () => {
    // This used to pin an exact set of one — `graphpack/types.ts`, reached via
    // `resolveSources` → `packIsComplete` → `readManifest` → `manifestSchema
    // .parse` — as the one genuine zod value import on the storeless graph,
    // measured at ~3–4 ms of a ~30 ms budget. Its own comment said an exact set
    // was what would make the day it got fixed impossible to miss. That day is
    // this commit: the schemas moved to `graphpack/schemas.ts`, imported only by
    // the two readers already off the fast path, and `readManifest` validates
    // structurally instead.
    //
    // The set is now EMPTY, which is strictly stronger than the pin it replaces:
    // it no longer tolerates one named module, so a brand-new module value-
    // importing zod fails here too — the gap the previous form left open.
    const graph = staticImportGraph(resolve(here, "index.ts"));
    const pkgRoot = resolve(here, "..", "..");
    const zodImporters = [...graph]
      .filter((file) => /from\s*["']zod["']/.test(readFileSync(file, "utf-8")))
      .map((file) => relative(pkgRoot, file))
      .sort();
    expect(zodImporters).toEqual([]);
  });

  it("the help path (buildProgram) imports zod from nowhere (PROTECTED)", () => {
    // The named-module check above (`kernel/config/schema.ts`,
    // `kernel/spec/validate.ts`) could only catch the two modules it names — a
    // third zod importer reaching the help path would have passed it silently.
    // Generalized (ruling R4) to the property those names were standing in for.
    const graph = staticImportGraph(
      resolve(here, "../kernel/project/cli/buildProgram.ts"),
    );
    const pkgRoot = resolve(here, "..", "..");
    const zodImporters = [...graph]
      .filter((file) => /from\s*["']zod["']/.test(readFileSync(file, "utf-8")))
      .map((file) => relative(pkgRoot, file))
      .sort();
    expect(zodImporters).toEqual([]);
  });
});
