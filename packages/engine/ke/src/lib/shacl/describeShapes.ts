import type {
  ConstraintDescription,
  DescribeShapesOptions,
  PropertyGroupDescription,
  ShapeDescription,
  ShapesDescription,
  Term,
} from "../types.js";
import checkPatterns from "./checkPatterns.js";
import { RDF_TYPE, RDFS_LABEL, SH, SH_VIOLATION } from "./constants.js";
import digestSha256 from "./digestSha256.js";
import formatTerm from "./formatTerm.js";
import readList from "./readList.js";
import readShapeIds from "./readShapeIds.js";
import readShapes from "./readShapes.js";
import readShapesGraph from "./readShapesGraph.js";
import resolveProfile from "./resolveProfile.js";
import type {
  ConstraintModel,
  GraphIndex,
  SelectRunner,
  ShapeModel,
} from "./types.js";

/** Orders by key; keys are unique, so no two compare equal. */
const byKey = (a: { key: string }, b: { key: string }) =>
  Number(a.key > b.key) - Number(a.key < b.key);

/** Terms in a stable order, since the store returns them in none. */
const sortTerms = (terms: Term[]): Term[] =>
  terms
    .map((term) => ({ key: formatTerm(term), term }))
    .sort(byKey)
    .map(({ term }) => term);

/** The number a literal states, or undefined when it states none. */
function readNumber(term: Term | undefined): number | undefined {
  if (term?.termType !== "Literal" || term.value.trim() === "") {
    return undefined;
  }
  const value = Number(term.value);
  return Number.isFinite(value) ? value : undefined;
}

/** The parameters of a constraint by predicate, with each RDF list given as its members. */
function describeParameters(
  graph: GraphIndex,
  constraint: ConstraintModel,
): Record<string, Term[]> {
  const parameters: Record<string, Term[]> = {};
  for (const { predicate, object } of constraint.triples) {
    const values = (object.termType === "Literal"
      ? undefined
      : readList(graph, object)) ?? [object];
    parameters[predicate] = [...(parameters[predicate] ?? []), ...values];
  }
  return parameters;
}

/** One constraint of a shape as data. */
function describeConstraint(
  graph: GraphIndex,
  constraint: ConstraintModel,
): ConstraintDescription {
  return {
    component: constraint.component,
    severity: constraint.severity,
    parameters: describeParameters(graph, constraint),
    shapes: constraint.references,
  };
}

/** Keys in the order of their shapes' identities, which no blank-node label decides. */
const byId = (keys: string[], ids: Map<string, string>): string[] =>
  [...keys].sort((a, b) => {
    const [left, right] = [ids.get(a) as string, ids.get(b) as string];
    return Number(left > right) - Number(left < right);
  });

/** A constraint's sort key: its component and parameters, blank nodes read as `_`. */
const constraintKey = (constraint: ConstraintDescription): string =>
  `${constraint.component} ${Object.entries(constraint.parameters)
    .map(
      ([predicate, terms]) =>
        `${predicate} ${terms.map((t) => (t.termType === "BlankNode" ? "_" : formatTerm(t))).join(" ")}`,
    )
    .sort()
    .join(" ")}`;

/** One shape as data: the model the validator runs, plus the shape's hints. */
function describeShape(
  graph: GraphIndex,
  shape: ShapeModel,
  ids: Map<string, string>,
  groupIds: Map<string, string>,
): ShapeDescription {
  const values = (name: string) =>
    graph.findObjects(shape.term, `${SH}${name}`);
  const order = readNumber(values("order").at(0));
  const group = values("group").at(0);
  return {
    key: shape.key,
    term: shape.term,
    id: ids.get(shape.key) as string,
    ...(shape.path ? { path: shape.path } : {}),
    targets: shape.targets.map((target) =>
      target.kind === "where" || target.kind === "explicit"
        ? { kind: target.kind, shape: ids.get(target.shape) as string }
        : target,
    ),
    properties: byId(shape.properties, ids),
    conditions: byId(shape.conditions, ids),
    deactivated: shape.deactivated,
    severity: values("severity").at(0)?.value ?? SH_VIOLATION,
    constraints: shape.constraints
      .map((constraint) => describeConstraint(graph, constraint))
      .map((constraint) => ({ constraint, key: constraintKey(constraint) }))
      .sort((a, b) => Number(a.key > b.key) - Number(a.key < b.key))
      .map(({ constraint }) => constraint),
    names: sortTerms(values("name")),
    descriptions: sortTerms(values("description")),
    ...(order === undefined ? {} : { order }),
    ...(group ? { group: groupIds.get(formatTerm(group)) as string } : {}),
    defaultValues: sortTerms(values("defaultValue")),
    values: shape.values,
  };
}

/** The prefix of a blank-node group's stable identity. */
const GROUP_ID = "urn:ke:group:";

/** What a group says, by which a blank group is known. */
const GROUP_PREDICATES = [
  `${RDF_TYPE}`,
  RDFS_LABEL,
  `${SH}order`,
  `${SH}name`,
  `${SH}description`,
];

/**
 * A group's stable identity: a named group's IRI; a blank group's
 * `urn:ke:group:<digest>`, the first 32 hexadecimal digits of a SHA-256
 * digest of what it says (its type, labels,
 * order, names and descriptions, blank values written as `_`),
 * so it is the same on every load whatever its label in the store. Two
 * blank groups that say the same thing share it: nothing tells them apart.
 *
 * @throws When the group is blank and the platform has no `crypto.subtle`.
 */
async function groupIdOf(graph: GraphIndex, term: Term): Promise<string> {
  if (term.termType === "NamedNode") return term.value;
  const said = GROUP_PREDICATES.flatMap((predicate) =>
    graph
      .findObjects(term, predicate)
      .map(
        (value) =>
          `${predicate} ${value.termType === "BlankNode" ? "_" : formatTerm(value)}`,
      ),
  ).sort();
  return `${GROUP_ID}${(await digestSha256(said.join("\n"))).slice(0, 32)}`;
}

/** A property group as data: its identity, labels and order. */
function describeGroup(
  graph: GraphIndex,
  term: Term,
  id: string,
): PropertyGroupDescription {
  const order = readNumber(graph.findObjects(term, `${SH}order`).at(0));
  return {
    key: formatTerm(term),
    id,
    term,
    labels: sortTerms(graph.findObjects(term, RDFS_LABEL)),
    ...(order === undefined ? {} : { order }),
  };
}

/**
 * Describe the shapes of a shapes graph as plain data: read them under the
 * profile with the validator's own reader, and add the presentation hints
 * (`sh:name`, `sh:description`, `sh:order`, `sh:group`, `sh:defaultValue`)
 * and the property groups the shapes name.
 *
 * Every query runs before the first identity is computed, which is the
 * first thing awaited.
 *
 * @note Impure — runs queries against the store behind `shapes`.
 * @throws When a shape is ill-formed or recursive, or when a blank-node shape
 * or group needs an identity and the platform has no `crypto.subtle`.
 */
export default async function describeShapes(
  shapes: SelectRunner,
  options: DescribeShapesOptions = {},
): Promise<ShapesDescription> {
  const profile = resolveProfile(options.profile);
  const graph = readShapesGraph(shapes, options.graph);
  const model = readShapes(graph, profile);
  checkPatterns(shapes, graph, model);
  const ids = await readShapeIds(graph, model);
  // Shapes in the order of their identities; named groups in the order of
  // their IRIs, then blank groups by their labels and identities: never by
  // a load-local label.
  const groupTerms = new Map<string, Term>();
  for (const shape of model.values()) {
    const group = graph.findObjects(shape.term, `${SH}group`).at(0);
    if (group) groupTerms.set(formatTerm(group), group);
  }
  const groupIds = new Map<string, string>();
  for (const [key, term] of groupTerms) {
    groupIds.set(key, await groupIdOf(graph, term));
  }
  const described = [...model.values()]
    .map((shape) => describeShape(graph, shape, ids, groupIds))
    .sort((a, b) => Number(a.id > b.id) - Number(a.id < b.id));
  const groups = new Map(
    [...groupTerms].map(([key, term]) => {
      const id = groupIds.get(key) as string;
      return [id, describeGroup(graph, term, id)] as const;
    }),
  );
  return {
    profile: profile.name,
    shapes: described,
    groups: [...groups.values()]
      .map((group) => ({
        group,
        key:
          group.term.termType === "BlankNode"
            ? `\uffff${group.labels.map(formatTerm).join(" ")}\u0000${group.id}`
            : group.id,
      }))
      .sort((a, b) => Number(a.key > b.key) - Number(a.key < b.key))
      .map(({ group }) => group),
  };
}
