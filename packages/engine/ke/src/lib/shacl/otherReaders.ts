import type { Term } from "../types.js";
import compileValueFilter from "./compileValueFilter.js";
import { RDF_TYPE, RDFS_CLASS, RDFS_SUBCLASS_OF, SH } from "./constants.js";
import formatTerm from "./formatTerm.js";
import isInstanceOf from "./isInstanceOf.js";
import readParameter from "./readParameter.js";
import requireSparqlTerm from "./requireSparqlTerm.js";
import type { ConstraintDraft, GraphIndex, ReadScope } from "./types.js";

// The remaining core components: closed shapes, fixed values and lists of
// allowed values, class hierarchies and unique values across targets.

/** IRIs of the properties a shape enumerates through `sh:property/sh:path`. */
function readPropertyPaths(graph: GraphIndex, shape: Term): string[] {
  return graph
    .findObjects(shape, `${SH}property`)
    .flatMap((property) => graph.findObjects(property, `${SH}path`))
    .filter((path) => path.termType === "NamedNode")
    .map((path) => path.value);
}

/** The IRIs of `sh:ignoredProperties`. */
function readIgnored(scope: ReadScope): string[] {
  return scope.graph
    .findObjects(scope.shape, `${SH}ignoredProperties`)
    .flatMap((list) => scope.readList(list) ?? [])
    .map((member) => member.value);
}

/** Compiles a closed shape: each triple from a value node with a predicate outside `allowed` fails. */
function readClosedWith(
  scope: ReadScope,
  mode: string,
  allowedBy: (predicate: string, value: string, fresh: () => string) => string,
): ConstraintDraft[] {
  const ignored = readIgnored(scope);
  const triples = scope.graph
    .findObjects(scope.shape, `${SH}ignoredProperties`)
    .map((object) => ({ predicate: `${SH}ignoredProperties`, object }));
  return readParameter(
    scope,
    "closed",
    "ClosedConstraintComponent",
    () => (compile) => {
      const { pattern, variable } = compile.bindValueNodes();
      const [predicate, object] = [
        compile.createVariable(),
        compile.createVariable(),
      ];
      // The store evaluates `NOT IN ()` to false, so an empty list is left out.
      const notIgnored =
        ignored.length > 0
          ? `${predicate} NOT IN (${ignored.map((iri) => `<${iri}>`).join(", ")}) && `
          : "";
      return {
        pattern: `${pattern} ${variable} ${predicate} ${object}
        FILTER(${notIgnored}!(${allowedBy(predicate, variable, compile.createVariable)}))`,
        value: object,
        path: predicate,
      };
    },
  )
    .filter((draft) => {
      const [value] = draft.triples;
      return value?.object.value === mode;
    })
    .map((draft) => ({ ...draft, triples: [...draft.triples, ...triples] }));
}

/** `sh:closed true`: value nodes use only the shape's own property paths. */
export function readClosed(scope: ReadScope): ConstraintDraft[] {
  const allowed = readPropertyPaths(scope.graph, scope.shape);
  return readClosedWith(scope, "true", (predicate) =>
    allowed.length === 0
      ? "false"
      : `${predicate} IN (${allowed.map((iri) => `<${iri}>`).join(", ")})`,
  );
}

/** Collects the properties `sh:closed sh:ByTypes` allows for instances of `type`. */
function collectProperties(
  graph: GraphIndex,
  type: Term,
  seen: Set<string>,
  found: Set<string>,
): void {
  const key = formatTerm(type);
  if (seen.has(key)) return;
  seen.add(key);
  for (const iri of readPropertyPaths(graph, type)) found.add(iri);
  if (isInstanceOf(graph, type, RDFS_CLASS)) {
    for (const parent of graph.findObjects(type, RDFS_SUBCLASS_OF)) {
      collectProperties(graph, parent, seen, found);
    }
    for (const shape of graph.findSubjects(`${SH}targetClass`, type)) {
      collectProperties(graph, shape, seen, found);
    }
  }
  if (isInstanceOf(graph, type, `${SH}NodeShape`)) {
    for (const shape of graph.findObjects(type, `${SH}node`)) {
      collectProperties(graph, shape, seen, found);
    }
  }
}

/** The `(type property)` pairs `sh:closed sh:ByTypes` allows, by shapes graph. */
const closedTypePairs = new WeakMap<GraphIndex, string>();

/**
 * The `(type property)` pairs of a shapes graph, as SPARQL `VALUES` rows:
 * each type with the properties its shapes and superclasses declare.
 * Computed once per shapes graph.
 */
function readClosedTypePairs(graph: GraphIndex): string {
  const known = closedTypePairs.get(graph);
  if (known !== undefined) return known;
  const types = new Map<string, Term>();
  for (const term of [
    ...graph.findSubjectsWith(`${SH}property`),
    ...graph.findSubjectsWith(RDFS_SUBCLASS_OF),
    ...graph.findSubjectsWith(`${SH}node`),
    ...graph.findSubjects(RDF_TYPE, {
      termType: "NamedNode",
      value: RDFS_CLASS,
    }),
  ]) {
    if (term.termType === "NamedNode") types.set(term.value, term);
  }
  const pairs: string[] = [];
  for (const type of types.values()) {
    const found = new Set<string>();
    collectProperties(graph, type, new Set(), found);
    for (const iri of found) pairs.push(`(<${type.value}> <${iri}>)`);
  }
  const rows = pairs.join(" ");
  closedTypePairs.set(graph, rows);
  return rows;
}

/**
 * `sh:closed sh:ByTypes`: value nodes use only `rdf:type` and the properties
 * their types declare, through the shapes and superclasses of each type.
 * The allowed pairs are worked out only for a shapes graph that uses it.
 */
export function readClosedByTypes(scope: ReadScope): ConstraintDraft[] {
  const { graph } = scope;
  const byTypes = graph
    .findObjects(scope.shape, `${SH}closed`)
    .some((value) => value.value === `${SH}ByTypes`);
  if (!byTypes) return [];
  const pairs = readClosedTypePairs(graph);
  return readClosedWith(scope, `${SH}ByTypes`, (predicate, value, fresh) => {
    const type = fresh();
    return `sameTerm(${predicate}, <${RDF_TYPE}>) || EXISTS { ${value} <${RDF_TYPE}> ${type} VALUES (${type} ${predicate}) { ${pairs} } }`;
  });
}

/** `sh:hasValue`: the given term is among the value nodes. */
export function readHasValue(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "hasValue",
    "HasValueConstraintComponent",
    (expected) => (compile) => {
      const { pattern, variable } = compile.bindValueNodes();
      const term = requireSparqlTerm(compile, expected);
      return {
        pattern: `FILTER NOT EXISTS { ${pattern} FILTER(sameTerm(${variable}, ${term})) }`,
      };
    },
  );
}

/** `sh:in`: each value node is a member of the list. */
export function readIn(scope: ReadScope): ConstraintDraft[] {
  return readParameter(scope, "in", "InConstraintComponent", (value) => {
    const members = scope.readList(value);
    if (!members)
      throw new Error(`SHACL: sh:in needs a list, got ${formatTerm(value)}`);
    return (compile) =>
      compileValueFilter(compile, (v) => {
        const tests = members.map(
          (member) => `sameTerm(${v}, ${requireSparqlTerm(compile, member)})`,
        );
        return `!(${tests.join(" || ") || "false"})`;
      });
  });
}

/** `sh:rootClass`: each value node is one of the classes or a subclass of one. */
export function readRootClass(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "rootClass",
    "RootClassConstraintComponent",
    (value) => {
      const roots = scope.readUnion(value);
      return (compile) =>
        compileValueFilter(compile, (v) => {
          const tests = roots.map((root) => {
            const iri = `<${root.value}>`;
            return `sameTerm(${v}, ${iri}) || EXISTS { ${v} <${RDFS_SUBCLASS_OF}>+ ${iri} }`;
          });
          return `!isIRI(${v}) || !(${tests.join(" || ") || "false"})`;
        });
    },
  );
}

/**
 * `sh:uniqueValuesFor`: no other target node of the shape has exactly the
 * same values for the properties as a value node that has any of them.
 */
export function readUniqueValuesFor(scope: ReadScope): ConstraintDraft[] {
  const key = scope.registerShape(scope.shape);
  return readParameter(
    scope,
    "uniqueValuesFor",
    "UniqueValuesForConstraintComponent",
    (value) => {
      const properties = scope
        .readUnion(value)
        .map((property) => `<${property.value}>`);
      return (compile) => {
        const { pattern, variable } = compile.bindValueNodes();
        const [other, any, a, b] = [
          compile.createVariable(),
          compile.createVariable(),
          compile.createVariable(),
          compile.createVariable(),
        ];
        const same = properties.map(
          (
            p,
          ) => `NOT EXISTS { ${variable} ${p} ${a} FILTER NOT EXISTS { ${other} ${p} ${a} } }
          && NOT EXISTS { ${other} ${p} ${b} FILTER NOT EXISTS { ${variable} ${p} ${b} } }`,
        );
        return {
          pattern: `${pattern} FILTER(EXISTS { ${variable} ${properties.join("|")} ${any} })
          FILTER EXISTS { ${compile.compileTargets(key, other)} FILTER(!sameTerm(${other}, ${variable}) && ${same.join(" && ")}) }`,
          keys: [variable],
        };
      };
    },
  );
}
