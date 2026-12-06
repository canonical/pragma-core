import type {
  ConstraintDescription,
  ShapeDescription,
  ShapesDescription,
  Term,
} from "@canonical/ke";
import type {
  RawShaclConstraint,
  RawShapeGroup,
  RawText,
} from "../shared/index.js";
import { SH } from "../shared/index.js";

const SH_VIOLATION = `${SH}Violation`;
const SH_OR = `${SH}OrConstraintComponent`;

/** The lexical form or IRI of a term; undefined for a blank node. */
const lexical = (term: Term | undefined): string | undefined =>
  term && term.termType !== "BlankNode" ? term.value : undefined;

/** A base-10 integer a literal states, or undefined. */
const integer = (term: Term | undefined): number | undefined => {
  const value = term?.termType === "Literal" ? Number(term.value) : Number.NaN;
  return Number.isInteger(value) ? value : undefined;
};

/** Literals as [value, language] pairs. */
const texts = (terms: Term[]): RawText[] =>
  terms.flatMap((term) =>
    term.termType === "Literal" ? [[term.value, term.language ?? ""]] : [],
  );

/** Whether a shape decides anything: active, and applying to every focus node. */
const isPlain = (
  shape: ShapeDescription | undefined,
): shape is ShapeDescription =>
  shape !== undefined && !shape.deactivated && shape.conditions.length === 0;

/**
 * The facts one property shape states, from its active constraints at
 * sh:Violation severity, plus its hints.
 */
const readFacts = (
  shape: ShapeDescription,
): Omit<
  RawShaclConstraint,
  "targetClass" | "property" | "fromOr" | "shape" | "severity"
> => {
  const enforced = shape.constraints.filter(
    (constraint) => constraint.severity === SH_VIOLATION,
  );
  const first = (name: string): Term | undefined =>
    enforced
      .map((constraint: ConstraintDescription) =>
        constraint.parameters[`${SH}${name}`]?.at(0),
      )
      .find((term) => term !== undefined);
  const all = (name: string): Term[] =>
    enforced.flatMap(
      (constraint) => constraint.parameters[`${SH}${name}`] ?? [],
    );
  // A value constraint states a fact only when it names one class or one
  // datatype: SHACL 1.2 lets sh:class and sh:datatype name a list, which
  // admits a value of ANY member, so a list narrows nothing. (The engine
  // refuses a sh:class that is not an IRI or a list of IRIs.)
  const single = (name: string): Term[] =>
    enforced.flatMap((constraint) => {
      const values = constraint.parameters[`${SH}${name}`] ?? [];
      return values.length === 1 ? values : [];
    });
  const classes = single("class").map((term) => term.value);
  const inValues = enforced.some((c) => c.parameters[`${SH}in`])
    ? all("in").flatMap((term) => lexical(term) ?? [])
    : undefined;
  const names = texts(shape.names);
  const descriptions = texts(shape.descriptions);
  const facts = {
    minCount: integer(first("minCount")),
    maxCount: integer(first("maxCount")),
    datatype: lexical(single("datatype").at(0)),
    classes: classes.length > 0 ? classes : undefined,
    nodeKind: lexical(first("nodeKind")),
    inValues,
    pattern: lexical(first("pattern")),
    minLength: integer(first("minLength")),
    maxLength: integer(first("maxLength")),
    uniqueLang: first("uniqueLang")?.value === "true" ? true : undefined,
    names: names.length > 0 ? names : undefined,
    descriptions: descriptions.length > 0 ? descriptions : undefined,
    order: shape.order,
    // The group's stable identity: its IRI, or for a blank group a digest of
    // what it says, so a blank group keeps its fields grouped and ordered
    // the same on every load.
    group: shape.group,
    defaultValue: lexical(shape.defaultValues.at(0)),
    defaulted:
      shape.defaultValues.length > 0 || shape.values.length > 0
        ? (true as const)
        : undefined,
  };
  return Object.fromEntries(
    Object.entries(facts).filter(([, value]) => value !== undefined),
  );
};

/** Orders rows by their content (class and property first), for a stable artifact. */
const compareRows = (a: RawShaclConstraint, b: RawShaclConstraint): number => {
  const [left, right] = [JSON.stringify(a), JSON.stringify(b)];
  return Number(left > right) - Number(left < right);
};

/**
 * Read the knowledge engine's description of the shapes into the rows the
 * schema compiler uses: one per property shape with a single-predicate path
 * that an active, unconditional node shape attaches, directly or inside an
 * active `sh:or` at violation severity, to a class it targets (explicitly or
 * by being the class). The property groups those rows name come with them.
 * Pure.
 */
export default function readShapeDescription(description: ShapesDescription): {
  constraints: RawShaclConstraint[];
  groups: RawShapeGroup[];
} {
  const shapes = new Map(description.shapes.map((shape) => [shape.key, shape]));
  const rows: RawShaclConstraint[] = [];
  const addProperties = (
    owner: ShapeDescription,
    targetClass: string,
    fromOr: boolean,
  ) => {
    for (const key of owner.properties) {
      const property = shapes.get(key);
      if (!isPlain(property) || property.path?.kind !== "predicate") {
        continue;
      }
      rows.push({
        targetClass,
        property: property.path.iri,
        shape: property.id,
        severity: property.severity,
        ...(fromOr ? { fromOr } : {}),
        ...readFacts(property),
      });
    }
  };
  for (const shape of description.shapes) {
    if (!isPlain(shape)) {
      continue;
    }
    for (const target of shape.targets) {
      if (target.kind !== "class") {
        continue;
      }
      addProperties(shape, target.class, false);
      for (const constraint of shape.constraints) {
        if (
          constraint.component !== SH_OR ||
          constraint.severity !== SH_VIOLATION
        ) {
          continue;
        }
        for (const branch of constraint.shapes) {
          const member = shapes.get(branch);
          if (isPlain(member)) {
            addProperties(member, target.class, true);
          }
        }
      }
    }
  }
  rows.sort(compareRows);
  const unique = rows.filter(
    (row, index) =>
      index === 0 ||
      compareRows(row, rows[index - 1] as RawShaclConstraint) !== 0,
  );
  const named = new Set(
    unique.flatMap((row) => (row.group ? [row.group] : [])),
  );
  const groups = description.groups
    .filter((group) => named.has(group.id))
    .map(
      (group): RawShapeGroup => ({
        uri: group.id,
        labels: texts(group.labels),
        ...(group.order === undefined ? {} : { order: group.order }),
      }),
    );
  return { constraints: unique, groups };
}
