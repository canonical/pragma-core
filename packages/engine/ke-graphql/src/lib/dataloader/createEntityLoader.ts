// =============================================================================
// Entity loader. One batched CONSTRUCT fetches the requested entities'
// triples AND the closure of their blank-node children in the same query —
// blank-node labels are only consistent within a single result set (a
// follow-up query per blank node is invalid SPARQL: labels are existential
// variables, and VALUES may not contain blank nodes).
//
// Guards: ke classifies an empty CONSTRUCT result as { type: "select" }
// (shape-based detection) — treated here as "all URIs missing". The closure
// query produces one row per (?p,?o) x (?bp,?bo) combination, so identical
// triples repeat — deduped by (subject, predicate, object identity).
// =============================================================================

import type { Quad, Term } from "@canonical/ke";
import DataLoader from "dataloader";
import { isSafeIri } from "../hardening/index.js";
import {
  compareCodePoints,
  type EntityValue,
  type MappedIR,
  type QueryFn,
  RDF_TYPE,
  type TripleSet,
  type TripleValue,
} from "../shared/index.js";
import { readEntityKey } from "./entityKey.js";

/** Separator that cannot occur in IRIs or well-formed literals. */
const SEP = "\u0000";

const convertToTripleValue = (
  term: Term,
  blankSets: Map<string, TripleSet>,
): TripleValue => {
  switch (term.termType) {
    case "NamedNode":
      return { kind: "uri", value: term.value };
    case "BlankNode": {
      let triples = blankSets.get(term.value);
      if (!triples) {
        triples = new Map();
        blankSets.set(term.value, triples);
      }
      return { kind: "blank", id: term.value, triples };
    }
    case "Literal":
      return {
        kind: "literal",
        value: term.value,
        datatype: term.datatype,
        language: term.language,
      };
  }
};

/**
 * The type an entity is served as: of its asserted types, the most
 * specific projected concrete class that `served` lists (any, when no list
 * is given), the least IRI in code-point order among equally specific ones,
 * mapped to the type name `served` gives it. Search reproduces this choice in
 * its query, so the two must change together. Only concrete
 * classes are valid runtime typenames (an abstract class's name makes
 * graphql-js reject it in resolveType), and a class with no type in the
 * schema (not projected under mode "explicit") is passed over, so another
 * asserted type can answer.
 */
const pickTypename = (
  typeUris: string[],
  mapped: MappedIR,
  served: ReadonlyMap<string, string> | undefined,
): string | undefined => {
  let best: string | undefined;
  let bestUri = "";
  let bestDepth = -1;
  for (const uri of typeUris) {
    const node = mapped.ir.classes.get(uri);
    const name = served ? served.get(uri) : mapped.nameMap.toGraphQL(uri);
    if (!node || node.isAbstract || !mapped.nameMap.toGraphQL(uri) || !name) {
      continue;
    }
    const depth = node.ancestors.length;
    if (
      depth > bestDepth ||
      (depth === bestDepth && compareCodePoints(uri, bestUri) < 0)
    ) {
      bestDepth = depth;
      bestUri = uri;
      best = name;
    }
  }
  return best;
};

/**
 * An entity's triples, sealed: any read of them throws `error`. What
 * identifies the entity (its IRI and its typename) stays readable.
 */
const seal = (triples: TripleSet, error: unknown): TripleSet =>
  new Proxy(triples, {
    get() {
      throw error;
    },
  });

/**
 * The classes whose instances a GraphQL type may serve, each with the type
 * name it is served as. For an object type or an interface: its class and
 * every declared class below it, each as itself. For a union: each member's
 * class and every class below it, as that member (a union's types are its
 * members only, so a subclass instance is served as the member it is one of).
 */
const classesServedAs = (
  mapped: MappedIR,
  typeName: string,
): ReadonlyMap<string, string> => {
  const members = mapped.unions.get(typeName)?.members;
  const projected = [...mapped.ir.classes.values()].filter((node) =>
    mapped.nameMap.toGraphQL(node.uri),
  );
  const served = new Map<string, string>();
  for (const root of members ?? [typeName]) {
    // Every generated type name maps back to its class.
    const rootUri = mapped.nameMap.toOWL(root) as string;
    for (const node of projected) {
      if (node.uri === rootUri || node.ancestors.includes(rootUri)) {
        const own = mapped.nameMap.toGraphQL(node.uri) as string;
        served.set(node.uri, members?.includes(own) === false ? root : own);
      }
    }
  }
  return served;
};

/**
 * Create the entity DataLoader: batches keys into one CONSTRUCT (including
 * the single-hop blank-node closure) and yields EntityValues, or null for
 * missing/typeless URIs. It is the one place that decides what an entity is
 * served as: a key made by `entityKey(type, iri)` answers null unless the
 * entity is an instance of the type's class or a declared subclass (so no
 * resolver serves another class's entity under a type whose required fields
 * it does not have), and its typename is the most specific such class; a
 * bare IRI key answers the entity as its own most specific type. An optional cacheMap shares the cache
 * across contexts ("process" mode); failed batches evict their keys so
 * errors are never memoized.
 *
 * `sealedBy` is the one place a refused store withholds its data: when it
 * answers an error, every entity of the batch keeps its IRI and typename
 * but its triples throw that error on any read, so no field of it (an
 * object field, a literal, `_meta`) answers, whatever path reached it.
 *
 * @note Impure — the returned loader executes SPARQL queries against the
 * store.
 */
export default function createEntityLoader(
  query: QueryFn,
  mapped: MappedIR,
  cacheMap?: Map<string, Promise<EntityValue | null>>,
  sealedBy: () => Promise<unknown> = async () => undefined,
): DataLoader<string, EntityValue | null> {
  const loader: DataLoader<string, EntityValue | null> = new DataLoader(
    (keys) =>
      batch(keys).catch((error) => {
        // A shared (process-lifetime) cache must not memoize failures:
        // evict the keys of a failed batch before rethrowing.
        for (const key of keys) {
          loader.clear(key);
        }
        throw error;
      }),
    cacheMap ? { cacheMap } : undefined,
  );
  const servedByType = new Map<string, ReadonlyMap<string, string>>();
  const servedAs = (typeName: string): ReadonlyMap<string, string> => {
    let classes = servedByType.get(typeName);
    if (!classes) {
      classes = classesServedAs(mapped, typeName);
      servedByType.set(typeName, classes);
    }
    return classes;
  };
  const batch = async (keys: ReadonlyArray<string>) => {
    const asked = keys.map(readEntityKey);
    // Injection guard: only IRIs safe to interpolate into an IRIREF
    // reach the query. An unsafe global ID is simply absent from VALUES and
    // resolves to null (not found), never to injected SPARQL.
    const values = [...new Set(asked.map(({ iri }) => iri))]
      .filter(isSafeIri)
      .map((uri) => `<${uri}>`)
      .join(" ");
    const result = await query(
      `CONSTRUCT { ?s ?p ?o . ?o ?bp ?bo }
       WHERE {
         VALUES ?s { ${values} }
         ?s ?p ?o .
         OPTIONAL { ?o ?bp ?bo . FILTER(isBlank(?o)) }
       }`,
    );
    // Empty CONSTRUCT results arrive select-shaped from ke.
    const quads: Quad[] = result.type === "construct" ? result.quads : [];
    const sealed = await sealedBy();

    // Group triples per subject; blank-node subjects fill the shared sets.
    const bySubject = new Map<string, TripleSet>();
    const blankSets = new Map<string, TripleSet>();
    const seen = new Set<string>();

    const resolveTripleSet = (subject: Term): TripleSet | undefined => {
      if (subject.termType === "NamedNode") {
        let set = bySubject.get(subject.value);
        if (!set) {
          set = new Map();
          bySubject.set(subject.value, set);
        }
        return set;
      }
      if (subject.termType === "BlankNode") {
        let set = blankSets.get(subject.value);
        if (!set) {
          set = new Map();
          blankSets.set(subject.value, set);
        }
        return set;
      }
      return undefined;
    };

    const encodeTermKey = (term: Term): string =>
      term.termType === "Literal"
        ? `L:${term.value}${SEP}${term.datatype ?? ""}${SEP}${term.language ?? ""}`
        : `${term.termType === "BlankNode" ? "B" : "N"}:${term.value}`;

    for (const quad of quads) {
      const set = resolveTripleSet(quad.subject);
      if (!set || quad.predicate.termType !== "NamedNode") {
        continue;
      }
      const key = `${encodeTermKey(quad.subject)}${SEP}${quad.predicate.value}${SEP}${encodeTermKey(quad.object)}`;
      if (seen.has(key)) {
        continue;
      }
      seen.add(key);
      const list = set.get(quad.predicate.value) ?? [];
      list.push(convertToTripleValue(quad.object, blankSets));
      set.set(quad.predicate.value, list);
    }

    return asked.map(({ typeName, iri: uri }) => {
      const triples = bySubject.get(uri);
      if (!triples) {
        return null;
      }
      const typeUris = (triples.get(RDF_TYPE) ?? [])
        .filter((v) => v.kind === "uri")
        .map((v) => (v as { value: string }).value);
      const typename = pickTypename(
        typeUris,
        mapped,
        typeName === undefined ? undefined : servedAs(typeName),
      );
      if (!typename) {
        return null; // URI exists but has no known class assertion
      }
      return {
        // The absolute IRI verbatim: loader key, EntityValue.uri, Node.uri, and
        // the connection cursor are all this one string.
        uri,
        typename,
        triples: sealed === undefined ? triples : seal(triples, sealed),
      } satisfies EntityValue;
    });
  };

  return loader;
}
