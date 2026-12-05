import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { createStore } from "@canonical/ke";
import {
  compile,
  createStoreQueryFn,
  executeLocal,
} from "@canonical/ke-graphql";
import { describe, expect, it } from "vitest";
import { resolvePackageJson } from "../refs/resolve.js";

const DS = "https://ds.canonical.com/";

/** Each `Class.property` of the design-system ontology and whether it is required. */
async function requiredFields(
  classes: string[],
): Promise<Map<string, boolean>> {
  const manifest = resolvePackageJson(
    createRequire(import.meta.url),
    "@canonical/design-system",
  );
  if (manifest === undefined) {
    throw new Error("@canonical/design-system is not installed");
  }
  const definitions = join(dirname(manifest), "definitions");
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
