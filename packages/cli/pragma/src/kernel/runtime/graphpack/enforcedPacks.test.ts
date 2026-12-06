import { existsSync, readdirSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import {
  createStore,
  DEFINITIONS_GRAPH,
  type SourceSpec,
  type Store,
  type ValidationMode,
} from "@canonical/ke";
import {
  type CompilerResult,
  compile,
  executeLocal,
  storeRefusal,
} from "@canonical/ke-graphql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

/**
 * The `definitions/` directory of each pack of this repository the command
 * line builds its store from, found by one file in it.
 */
const DEFINITIONS: readonly string[] = [
  require.resolve("@canonical/design-system/definitions/ontology.ttl"),
  require.resolve("@canonical/anatomy-dsl/definitions/ontology.ttl"),
  require.resolve("@canonical/token-ontology/definitions/dt.ttl"),
  require.resolve("@canonical/code-standards/definitions/CodeStandard.ttl"),
].map((file) => dirname(file));

/** Every Turtle file under a directory, sorted. */
const turtleUnder = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir)
        .sort()
        .flatMap((entry) => {
          const path = join(dir, entry);
          if (statSync(path).isDirectory()) return turtleUnder(path);
          return path.endsWith(".ttl") ? [path] : [];
        })
    : [];

/**
 * The definitions of every pack, loaded into the definitions graph so the
 * schema reads its classes and properties from them alone, and, unless
 * `data` is false, every pack's data.
 */
const sources = (data = true, extra: string[] = []): SourceSpec[] =>
  DEFINITIONS.flatMap((definitions) => {
    return [
      ...turtleUnder(definitions).map((path) => ({
        patterns: [path],
        graph: DEFINITIONS_GRAPH,
      })),
      ...(data ? turtleUnder(join(definitions, "..", "data")) : []),
    ];
  }).concat(extra.map((content) => ({ content })));

/** The SDL compiled from the packs under a validation mode. */
const sdlUnder = async (
  validation: ValidationMode,
  extra: string[] = [],
): Promise<string> => {
  const each = await createStore({ sources: sources(true, extra), validation });
  try {
    return (await compile(each)).sdl;
  } finally {
    each.dispose();
  }
};

describe("the packs' graph on a store that enforces its shapes", () => {
  let store: Store;
  let compiled: CompilerResult;

  beforeAll(async () => {
    store = await createStore({ sources: sources(), validation: "enforce" });
    compiled = await compile(store);
  }, 120_000);

  afterAll(() => store.dispose());

  it("conforms, so it is served", async () => {
    expect(storeRefusal(store)).toBeUndefined();
    const result = await executeLocal({
      schema: compiled.schema,
      source: "{ components(first: 1) { edges { node { uri name } } } }",
      contextValue: compiled.createContext(store),
    });
    expect("errors" in result ? result.errors : undefined).toBeUndefined();
  });

  it.each<ValidationMode>(["off", "report"])(
    "prints the same SDL under %s as under enforce",
    async (validation) => {
      expect(compiled.sdl).toContain("# validated-store: false");
      expect(await sdlUnder(validation)).toBe(compiled.sdl);
    },
    120_000,
  );

  it("prints the same schema whatever definitions a data file states", async () => {
    // A data file that declares a class and contradicts a range: the
    // schema reads definitions from the definitions graph only.
    const stray = `@prefix ds: <https://ds.canonical.com/> .
      @prefix owl: <http://www.w3.org/2002/07/owl#> .
      @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
      @prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
      ds:Zz a owl:Class . ds:name rdfs:range xsd:integer .`;
    expect(await sdlUnder("enforce", [stray])).toBe(compiled.sdl);
  }, 120_000);
});
