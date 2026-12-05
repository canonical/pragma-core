import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createStore } from "@canonical/ke";
import {
  compile,
  createStoreQueryFn,
  executeLocal,
} from "@canonical/ke-graphql";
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
  });
  try {
    const prefixes = { ds: DS };
    const compiled = await compile(createStoreQueryFn(store), prefixes);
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
  it("keeps every generated field's name and type", async () => {
    // A change to how shapes or annotations set a field's cardinality renames
    // fields (`providesTypes` and `providesType`) and changes their types, which
    // breaks every query that selects them. This pins all of them; regenerate it
    // with `vitest -u` only for a change that is meant to break those queries.
    const sources = Object.keys(PACKS).flatMap((pack) => {
      const definitions = definitionsOf(pack);
      return readdirSync(definitions)
        .filter((file) => file.endsWith(".ttl"))
        .sort()
        .map((file) => join(definitions, file));
    });
    const store = await createStore({ sources });
    try {
      const compiled = await compile(createStoreQueryFn(store), store.prefixes);
      await expect(fieldSignatures(compiled.schema)).toMatchFileSnapshot(
        "__fixtures__/packFields.txt",
      );
    } finally {
      store.dispose();
    }
  }, 60_000);
});
