import { describe, expect, it } from "vitest";
import type { ClassNode, OntologyIR } from "../shared/index.js";
import orderSuperclasses from "./orderSuperclasses.js";

const node = (uri: string, superclasses: string[]): ClassNode =>
  ({ uri, superclasses }) as unknown as ClassNode;

describe("orderSuperclasses", () => {
  it("lists ancestors nearest first, by IRI at one distance, each once, skipping unknown classes", () => {
    const classes = new Map(
      [
        node("ex:Thing", []),
        node("ex:Left", ["ex:Thing"]),
        node("ex:Right", ["ex:Thing", "ex:Outside"]),
        node("ex:Both", ["ex:Right", "ex:Left"]),
        node("ex:Deep", ["ex:Thing", "ex:Both"]),
      ].map((n) => [n.uri, n]),
    );
    const ir = { classes } as unknown as OntologyIR;
    expect(
      orderSuperclasses(ir, classes.get("ex:Deep") as ClassNode).map(
        (n) => n.uri,
      ),
    ).toEqual(["ex:Both", "ex:Thing", "ex:Left", "ex:Right"]);
  });
});
