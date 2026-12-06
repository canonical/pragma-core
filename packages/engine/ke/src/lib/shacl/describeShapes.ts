import { createHash } from "node:crypto";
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
 * `urn:ke:group:<digest>`, a digest of what it says (its type, labels,
 * order, names and descriptions, blank values written as `_`),
 * so it is the same on every load whatever its label in the store. Two
 * blank groups that say the same thing share it: nothing tells them apart.
 */
function groupIdOf(graph: GraphIndex, term: Term): string {
  if (term.termType === "NamedNode") return term.value;
  const said = GROUP_PREDICATES.flatMap((predicate) =>
    graph
      .findObjects(term, predicate)
      .map(
        (value) =>
          `${predicate} ${value.termType === "BlankNode" ? "_" : formatTerm(value)}`,
      ),
  ).sort();
  return `${GROUP_ID}${createHash("sha256").update(said.join("\n")).digest("hex").slice(0, 32)}`;
}

/**
 * The identity of what a set of shapes makes the validator enforce: per
 * shape, by stable identity, its path, targets, property shapes,
 * conditions, activation, severity, active constraints (component,
 * effective severity, parameters, referred shapes), default values and
 * constant values; blank values written as `_`. Two readings that agree on
 * every fact a consumer may rely on (what is required, at which severity,
 * when, of which kind) share it; hints (names, descriptions, order, groups)
 * do not enter it.
 */
function digestOf(shapes: ShapeDescription[]): string {
  const ids = new Map(shapes.map((shape) => [shape.key, shape.id]));
  const spell = (term: Term) =>
    term.termType === "BlankNode" ? "_" : formatTerm(term);
  // Every key a shape refers to is a shape of the same description.
  const idsOf = (keys: string[]) =>
    keys.map((key) => ids.get(key) as string).sort();
  const facts = shapes.map((shape) =>
    JSON.stringify([
      shape.id,
      shape.path ?? null,
      shape.targets.map((target) =>
        target.kind === "node" ? ["node", spell(target.node)] : target,
      ),
      idsOf(shape.properties),
      idsOf(shape.conditions),
      shape.deactivated,
      shape.severity,
      shape.constraints.map((constraint) => [
        constraint.component,
        constraint.severity,
        Object.entries(constraint.parameters)
          .map(([name, values]) => [name, values.map(spell)])
          .sort(),
        idsOf(constraint.shapes),
      ]),
      shape.defaultValues.map(spell),
      shape.values.map(spell),
    ]),
  );
  return createHash("sha256").update(facts.join("\n")).digest("hex");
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
 * @note Impure — runs queries against the store behind `shapes`.
 * @throws When a shape is ill-formed or recursive.
 */
export default function describeShapes(
  shapes: SelectRunner,
  options: DescribeShapesOptions = {},
): ShapesDescription {
  const profile = resolveProfile(options.profile);
  const graph = readShapesGraph(shapes, options.graph);
  const model = readShapes(graph, profile);
  checkPatterns(shapes, graph, model);
  const ids = readShapeIds(graph, model);
  // Shapes in the order of their identities; named groups in the order of
  // their IRIs, then blank groups by their labels and identities: never by
  // a load-local label.
  const groupTerms = new Map<string, Term>();
  for (const shape of model.values()) {
    const group = graph.findObjects(shape.term, `${SH}group`).at(0);
    if (group) groupTerms.set(formatTerm(group), group);
  }
  const groupIds = new Map(
    [...groupTerms].map(([key, term]) => [key, groupIdOf(graph, term)]),
  );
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
    digest: digestOf(described),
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
