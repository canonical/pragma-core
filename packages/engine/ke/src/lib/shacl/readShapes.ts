import type { Term } from "../types.js";
import compilePath from "./compilePath.js";
import { RDF_TYPE, RDFS_SUBCLASS_OF, SH, SH_VIOLATION } from "./constants.js";
import formatTerm from "./formatTerm.js";
import readList from "./readList.js";
import readPath from "./readPath.js";
import type {
  GraphIndex,
  ReadScope,
  ShaclProfile,
  ShapeModel,
  ShapesModel,
} from "./types.js";

/** The instances of a class and of its subclasses in the shapes graph. */
function readInstances(graph: GraphIndex, classIri: string): Term[] {
  const classes: Term[] = [{ termType: "NamedNode", value: classIri }];
  const seen = new Set<string>();
  const instances: Term[] = [];
  for (let current = classes.pop(); current; current = classes.pop()) {
    const key = formatTerm(current);
    if (seen.has(key)) continue;
    seen.add(key);
    instances.push(...graph.findSubjects(RDF_TYPE, current));
    classes.push(...graph.findSubjects(RDFS_SUBCLASS_OF, current));
  }
  return instances;
}

/** Every node of the shapes graph that is a shape under the profile. */
function findShapeNodes(graph: GraphIndex, profile: ShaclProfile): Term[] {
  const parameters = profile.components.flatMap(
    (component) => component.parameters,
  );
  const candidates = [
    ...profile.shapeClasses.flatMap((shapeClass) =>
      readInstances(graph, shapeClass),
    ),
    ...[
      ...profile.targetPredicates,
      ...parameters,
      ...profile.shapeValued,
      ...profile.shapeListValued,
    ].flatMap((predicate) => graph.findSubjectsWith(predicate)),
    ...profile.shapeValued.flatMap((predicate) =>
      graph
        .findSubjectsWith(predicate)
        .flatMap((subject) => graph.findObjects(subject, predicate)),
    ),
    ...profile.shapeListValued.flatMap((predicate) =>
      graph
        .findSubjectsWith(predicate)
        .flatMap((subject) => graph.findObjects(subject, predicate))
        .flatMap((list) => readList(graph, list) ?? []),
    ),
  ];
  return candidates.filter((term) => term.termType !== "Literal");
}

/** Reads one shape node into its model. `registerShape` registers the shapes it refers to. */
function readShape(
  graph: GraphIndex,
  profile: ShaclProfile,
  term: Term,
  registerShape: (term: Term) => string,
): ShapeModel {
  const value = (name: string) => graph.findObjects(term, `${SH}${name}`).at(0);
  const pathNode = value("path");
  const path = pathNode ? readPath(graph, pathNode) : undefined;
  const scope: ReadScope = {
    graph,
    shape: term,
    path,
    registerShape,
    readList: (node) => readList(graph, node),
    readParents: () => graph.findSubjects(`${SH}property`, term),
    readUnion: (node) => profile.readUnion(graph, node),
    readPairPath: (node) => profile.readPairPath(graph, node),
    nodeKinds: profile.nodeKinds,
    profile,
  };
  const severity = value("severity")?.value ?? SH_VIOLATION;
  const messages = graph.findObjects(term, `${SH}message`);
  const { values, defaults } = profile.readValues(scope);

  const constraints = profile.components.flatMap((component) =>
    component.read(scope).flatMap((draft) => {
      const annotations = profile.annotate(scope, draft.triples);
      if (annotations.deactivated) return [];
      return [
        {
          component: draft.component,
          severity: annotations.severity ?? draft.severity ?? severity,
          messages:
            [annotations.messages, draft.messages ?? [], messages].find(
              (candidate) => candidate.length > 0,
            ) ?? [],
          triples: draft.triples,
          references: draft.references,
          source: draft.source,
          reportsFailure: draft.reportsFailure,
          compile: draft.compile,
        },
      ];
    }),
  );

  return {
    key: formatTerm(term),
    term,
    path,
    targets: profile.readTargets(scope, profile.isImplicitClass(graph, term)),
    constraints,
    properties: graph
      .findObjects(term, `${SH}property`)
      .filter(
        (property) =>
          !profile.annotate(scope, [
            { predicate: `${SH}property`, object: property },
          ]).deactivated,
      )
      .map(registerShape),
    conditions: profile.readConditions(scope).map(registerShape),
    deactivated: value("deactivated")?.value === "true",
    values,
    defaults,
  };
}

/**
 * A blank-node shape as a person can find it in the Turtle: the property
 * shape on its path within the shape that declares it, and how many
 * siblings share that path. A named shape is its IRI.
 */
export function nameShape(
  graph: GraphIndex,
  term: Term,
  seen: string[] = [],
): string {
  if (term.termType !== "BlankNode") return formatTerm(term);
  const pathNode = graph.findObjects(term, `${SH}path`).at(0);
  const path = pathNode ? compilePath(readPath(graph, pathNode)) : undefined;
  const parent = graph
    .findSubjects(`${SH}property`, term)
    .find((candidate) => !seen.includes(formatTerm(candidate)));
  if (!parent) {
    return path ? `the blank shape on ${path}` : "a blank shape";
  }
  const siblings = graph
    .findObjects(parent, `${SH}property`)
    .filter((sibling) => {
      const node = graph.findObjects(sibling, `${SH}path`).at(0);
      return (node ? compilePath(readPath(graph, node)) : undefined) === path;
    }).length;
  const owner = nameShape(graph, parent, [...seen, formatTerm(term)]);
  return `the property shape on ${path ?? "no path"} of ${owner}${siblings > 1 ? ` (one of ${siblings} on that path)` : ""}`;
}

/** The error of a shape that cannot be read, with the shape named for a person. */
function renameShape(error: Error, graph: GraphIndex, term: Term): Error {
  if (term.termType !== "BlankNode") return error;
  return new Error(
    error.message.split(formatTerm(term)).join(nameShape(graph, term)),
  );
}

/** The shapes a shape refers to, for the recursion check. */
function readReferences(shape: ShapeModel): string[] {
  return [
    ...shape.constraints.flatMap((constraint) => constraint.references),
    ...shape.properties,
    ...shape.conditions,
    ...shape.targets.flatMap((target) =>
      target.kind === "where" ? [target.shape] : [],
    ),
  ];
}

/**
 * Refuse a shapes graph where a shape refers to itself, directly or through
 * other shapes, since the compiled queries inline every referenced shape.
 *
 * @throws With the cycle, when one exists.
 */
function assertNotRecursive(shapes: ShapesModel): void {
  const done = new Set<string>();
  const visit = (key: string, stack: string[]): void => {
    if (stack.includes(key)) {
      const cycle = [...stack.slice(stack.indexOf(key)), key].join(" → ");
      throw new Error(`SHACL: recursive shapes are not supported: ${cycle}`);
    }
    if (done.has(key)) return;
    // Every reference was registered as a shape while reading.
    const shape = shapes.get(key) as ShapeModel;
    for (const reference of readReferences(shape)) {
      visit(reference, [...stack, key]);
    }
    done.add(key);
  };
  for (const key of shapes.keys()) visit(key, []);
}

/**
 * Read every shape of a shapes graph under a profile, and refuse recursion.
 *
 * @throws When a shape is ill-formed or recursive.
 */
export default function readShapes(
  graph: GraphIndex,
  profile: ShaclProfile,
): ShapesModel {
  const shapes: ShapesModel = new Map();
  const pending = new Map<string, Term>();
  const seen = new Set<string>();
  const registerShape = (term: Term) => {
    const key = formatTerm(term);
    if (!seen.has(key)) {
      seen.add(key);
      pending.set(key, term);
    }
    return key;
  };
  for (const term of findShapeNodes(graph, profile)) registerShape(term);
  for (
    let next = pending.entries().next();
    !next.done;
    next = pending.entries().next()
  ) {
    const [key, term] = next.value;
    pending.delete(key);
    try {
      shapes.set(key, readShape(graph, profile, term, registerShape));
    } catch (error) {
      throw renameShape(error as Error, graph, term);
    }
  }
  assertNotRecursive(shapes);
  return shapes;
}
