import { describe, expect, it } from "vitest";
import { installedDistribution } from "../distribution/registry.js";
import { embeddedManifest } from "../runtime/graphpack/embedded.js";
import { DEFAULT_PREFIX_MAP } from "./prefixes.js";

describe("DEFAULT_PREFIX_MAP", () => {
  it("is the standard RDF vocabulary plus the distribution's declared namespaces", () => {
    // A literal pin, not a re-derivation: the point is that editing the
    // distribution's `prefixes` is what moves this map, and that the standard
    // half stays kernel-owned. A reviewer reads the values here.
    expect(DEFAULT_PREFIX_MAP).toEqual({
      rdfs: "http://www.w3.org/2000/01/rdf-schema#",
      owl: "http://www.w3.org/2002/07/owl#",
      skos: "http://www.w3.org/2004/02/skos/core#",
      ex: "https://example.com/recipes#",
    });
  });

  it("binds every declared prefix to the same IRI the snapshot does", () => {
    // Two independently produced maps: this compiled-in constant, and the
    // snapshot's harvested manifest. Neither derives the other, so agreement
    // is a real claim. Every namespace the distribution DECLARES must be bound
    // there; a standard one the snapshot's graph never uses may be absent, but
    // never bound to another IRI.
    const shipped = embeddedManifest().prefixes;
    const declared = installedDistribution().config.prefixes ?? {};
    for (const [prefix, namespace] of Object.entries(DEFAULT_PREFIX_MAP)) {
      if (prefix in declared || shipped[prefix] !== undefined) {
        expect(shipped[prefix], `pack binding for \`${prefix}:\``).toBe(
          namespace,
        );
      }
    }
    expect(Object.keys(declared).length).toBeGreaterThan(0);
  });
});
