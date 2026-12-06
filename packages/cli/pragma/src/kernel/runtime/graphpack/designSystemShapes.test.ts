import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import {
  createStore,
  DEFINITIONS_GRAPH,
  type ValidationMode,
} from "@canonical/ke";
import { compile, executeLocal } from "@canonical/ke-graphql";
import type { GraphQLSchema } from "graphql";
import { isInterfaceType, isObjectType } from "graphql";
import { describe, expect, it } from "vitest";

const DS = "https://ds.canonical.com/";

/**
 * The packs of this repository whose definitions the command line builds into its
 * store, each with one file of its `definitions/` to find the directory by (one
 * pack exports only its entry point and `definitions/*`).
 */
const PACKS: Record<string, string> = {
  "@canonical/design-system": "ontology.ttl",
  "@canonical/anatomy-dsl": "ontology.ttl",
  "@canonical/token-ontology": "dt.ttl",
  "@canonical/code-standards": "CodeStandard.ttl",
};

/** The `definitions/` directory of an installed pack. */
function definitionsOf(pack: string): string {
  return dirname(
    createRequire(import.meta.url).resolve(
      `${pack}/definitions/${PACKS[pack]}`,
    ),
  );
}

/** Every field of every generated object and interface type, as `Type.field: Type`. */
function fieldSignatures(schema: GraphQLSchema): string {
  const lines: string[] = [];
  for (const type of Object.values(schema.getTypeMap())) {
    if (
      type.name.startsWith("__") ||
      !(isObjectType(type) || isInterfaceType(type))
    ) {
      continue;
    }
    for (const field of Object.values(type.getFields())) {
      lines.push(`${type.name}.${field.name}: ${String(field.type)}`);
    }
  }
  return `${lines.sort().join("\n")}\n`;
}

/** Each `Class.property` of the design-system ontology and whether it is required. */
async function requiredFields(
  classes: string[],
): Promise<Map<string, boolean>> {
  const definitions = definitionsOf("@canonical/design-system");
  const store = await createStore({
    sources: [
      join(definitions, "ontology.ttl"),
      join(definitions, "shapes.ttl"),
    ],
    prefixes: { ds: DS },
  });
  try {
    const compiled = await compile(store);
    const fields = new Map<string, boolean>();
    for (const name of classes) {
      const result = (await executeLocal({
        schema: compiled.schema,
        source: `{ ontologyClass(uri: "${DS}${name}") { properties { name required } } }`,
        contextValue: compiled.createContext(store),
      })) as {
        data?: {
          ontologyClass: { properties: { name: string; required: boolean }[] };
        };
        errors?: unknown[];
      };
      expect(result.errors).toBeUndefined();
      for (const property of result.data?.ontologyClass.properties ?? []) {
        fields.set(`${name}.${property.name}`, property.required);
      }
    }
    return fields;
  } finally {
    store.dispose();
  }
}

describe("the design-system shapes in the browsable ontology", () => {
  it("make a field required only from a shape at violation severity", async () => {
    const fields = await requiredFields([
      "ChangeLogEntry",
      "Concept",
      "Property",
      "Subcomponent",
      "UIBlock",
    ]);
    // Warning shapes: requirements the data does not meet yet.
    expect({
      change: fields.get("ChangeLogEntry.change"),
      owner: fields.get("ChangeLogEntry.owner"),
      changeType: fields.get("ChangeLogEntry.changeType"),
      conceptType: fields.get("Concept.conceptTypes"),
      propertyName: fields.get("Property.name"),
      parentComponent: fields.get("Subcomponent.parentComponents"),
    }).toEqual({
      change: false,
      owner: false,
      changeType: false,
      conceptType: false,
      propertyName: false,
      parentComponent: false,
    });
    // Violation shapes still make their fields required.
    expect(fields.get("ChangeLogEntry.timestamp")).toBe(true);
    expect(fields.get("UIBlock.tier")).toBe(true);
  }, 60_000);
});

describe("the schema compiled from the packs' definitions", () => {
  /** Every Turtle file of every pack's `definitions/`, in the definitions graph. */
  const definitionSources = () =>
    Object.keys(PACKS).flatMap((pack) => {
      const definitions = definitionsOf(pack);
      return readdirSync(definitions)
        .filter((file) => file.endsWith(".ttl"))
        .sort()
        .map((file) => ({
          patterns: [join(definitions, file)],
          graph: DEFINITIONS_GRAPH,
        }));
    });

  // A change to how shapes or annotations set a field's cardinality renames
  // fields (`providesTypes` and `providesType`) and changes their types, which
  // breaks every query that selects them. These pin all of them, for a store
  // that only reports what its shapes find and for one that enforces them
  // (required fields non-null); regenerate them with `vitest -u` only for a
  // change that is meant to break those queries.
  it.each<[ValidationMode, string]>([
    ["report", "__fixtures__/packFields.txt"],
    ["enforce", "__fixtures__/packFields.enforce.txt"],
  ])(
    "keeps every generated field's name and type under %s",
    async (validation, fixture) => {
      const store = await createStore({
        sources: definitionSources(),
        validation,
      });
      try {
        const compiled = await compile(store);
        await expect(fieldSignatures(compiled.schema)).toMatchFileSnapshot(
          fixture,
        );
      } finally {
        store.dispose();
      }
    },
    60_000,
  );
});
