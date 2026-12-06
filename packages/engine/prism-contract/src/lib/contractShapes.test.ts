import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CONTRACT_SHAPES_PATH,
  readContractShapes,
  resolveContractShapesPath,
} from "./contractShapes.js";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const shippedShapes = join(packageRoot, "schema/shapes.ttl");

describe("resolveContractShapesPath", () => {
  it("resolves the source layout: src/lib is two levels below the root", () => {
    expect(resolveContractShapesPath(join(packageRoot, "src/lib"))).toBe(
      shippedShapes,
    );
  });

  it("resolves the build layout: dist/esm/lib is three levels below the root", () => {
    expect(resolveContractShapesPath(join(packageRoot, "dist/esm/lib"))).toBe(
      shippedShapes,
    );
  });

  it("throws, naming both candidates, when neither exists", () => {
    expect(() =>
      resolveContractShapesPath("/nowhere/definitely/missing/src/lib"),
    ).toThrow("/nowhere/definitely/missing/schema/shapes.ttl");
  });
});

describe("readContractShapes", () => {
  it("reads the shipped file", () => {
    expect(existsSync(CONTRACT_SHAPES_PATH)).toBe(true);
    const text = readContractShapes();
    expect(text).toContain("# The SHACL shapes of the Prism contract.");
    expect(text).toContain("sh:targetSubjectsOf graphql:titleFrom");
  });
});
