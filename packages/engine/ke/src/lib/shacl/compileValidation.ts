import type { ShaclPath, Term } from "../types.js";
import compilePath from "./compilePath.js";
import {
  RDF_TYPE,
  RDFS_SUBCLASS_OF,
  SH,
  VALIDATION_GRAPH,
  VARIABLE_PREFIX,
} from "./constants.js";
import formatTerm from "./formatTerm.js";
import type {
  CompiledQuery,
  CompileOptions,
  CompileScope,
  ConstraintModel,
  ShapeModel,
  ShapesModel,
  TargetModel,
  ValueNodes,
} from "./types.js";

/** The longest query the compiler writes before it gives up. */
const MAX_QUERY_LENGTH = 4_000_000;

/** A nested `sh:sparql` constraint that can report a failure, and where it is reached from. */
interface FailureProbe {
  shape: ShapeModel;
  constraint: ConstraintModel;
  /** A shape with focus nodes from which the constraint is reached. */
  root: ShapeModel;
}

/** State shared while one query is compiled. */
interface QueryContext {
  shapes: ShapesModel;
  parents: Map<string, ShapeModel[]>;
  options: CompileOptions;
  next: { value: number };
  /** Conformance expressions already compiled, by shape key and variable. */
  conforms: Map<string, string>;
  /** The shape whose query this is. */
  root: ShapeModel;
  /** Nested constraints that can report a failure, shared by every query. */
  probes: Map<ConstraintModel, FailureProbe>;
}

const RESULT_VARIABLES = {
  constraint: `?${VARIABLE_PREFIX}c`,
  value: `?${VARIABLE_PREFIX}value`,
  path: `?${VARIABLE_PREFIX}path`,
  key: (index: number) => `?${VARIABLE_PREFIX}key${index}`,
};

/** Returns a fresh variable name. */
function createVariable(context: QueryContext): string {
  context.next.value += 1;
  return `?${VARIABLE_PREFIX}${context.next.value}`;
}

/** The SPARQL form of a term, or undefined for a blank node a query cannot name. */
function formatSparqlTerm(term: Term): string | undefined {
  return term.termType === "BlankNode" ? undefined : formatTerm(term);
}

/** Whether a path can match with no step at all, reaching the node it starts from. */
function isNullable(path: ShaclPath): boolean {
  switch (path.kind) {
    case "predicate":
      return false;
    case "zeroOrMore":
    case "zeroOrOne":
      return true;
    case "sequence":
      return path.paths.every(isNullable);
    case "alternative":
      return path.paths.some(isNullable);
    default:
      return isNullable(path.path);
  }
}

/** A pattern binding `into` to the nodes reached from `focus` by `path`. */
function compilePathPattern(
  context: QueryContext,
  path: ShaclPath,
  focus: string,
  into: string,
): string {
  const pattern = `${focus} ${compilePath(path)} ${into}`;
  if (!isNullable(path)) return pattern;
  // The store finds no zero-length match from a term that is the subject
  // or object of no triple, such as a literal focus node, wherever the
  // zero-length step sits in the path. Such a term reaches only itself.
  const [predicate, other] = [createVariable(context), createVariable(context)];
  return `{ ${pattern} } UNION { BIND(${focus} AS ${into})
    FILTER NOT EXISTS { { ${focus} ${predicate} ${other} } UNION { ${other} ${predicate} ${focus} } } }`;
}

/** The value nodes of a shape from a bound focus variable, bound to `into`. */
function compileValueNodes(
  context: QueryContext,
  shape: ShapeModel,
  focus: string,
  into: string,
): string {
  if (!shape.path) return `BIND(${focus} AS ${into})`;
  const reached = compilePathPattern(context, shape.path, focus, into);
  const constants = (terms: Term[]) => terms.map(formatTerm).join(" ");
  if (shape.values.length > 0) {
    return `{ ${reached} } UNION { VALUES ${into} { ${constants(shape.values)} } }`;
  }
  if (shape.defaults.length > 0) {
    const any = createVariable(context);
    return `{ ${reached} } UNION { VALUES ${into} { ${constants(shape.defaults)} }
      FILTER NOT EXISTS { ${compilePathPattern(context, shape.path, focus, any)} } }`;
  }
  return reached;
}

/** Refuses a compiled text longer than the compiler writes. */
function assertLength(text: string, shape: ShapeModel): string {
  if (text.length > MAX_QUERY_LENGTH) {
    throw new Error(
      `SHACL: the shape ${shape.key} compiles to more than ${MAX_QUERY_LENGTH} characters of SPARQL; a shape reached along many routes (through sh:node, sh:and, sh:or and the like) is written out once per route`,
    );
  }
  return text;
}

/**
 * A boolean expression: the bound `variable` conforms to the shape with
 * `key`. A shape is compiled once per variable and query, so a shape
 * reached twice for the same variable repeats the same text.
 */
function compileConforms(
  context: QueryContext,
  key: string,
  variable: string,
): string {
  const shape = context.shapes.get(key);
  if (!shape || shape.deactivated) return "true";
  const memo = `${key} ${variable}`;
  const known = context.conforms.get(memo);
  if (known !== undefined) return known;
  const scope = createScope(context, shape, variable);
  const active = shape.constraints.filter((constraint) =>
    context.options.disallowed(constraint.severity),
  );
  for (const constraint of active) {
    if (constraint.reportsFailure && !context.probes.has(constraint)) {
      context.probes.set(constraint, { shape, constraint, root: context.root });
    }
  }
  const constraints = active.map(
    (constraint) => `NOT EXISTS { ${constraint.compile(scope).pattern} }`,
  );
  const properties = shape.properties.map((property) => {
    const { pattern, variable: value } = scope.bindValueNodes();
    return `NOT EXISTS { ${pattern} FILTER(!(${compileConforms(context, property, value)})) }`;
  });
  const body = [...constraints, ...properties].join(" && ") || "true";
  const conditions = compileConditions(context, shape, variable);
  const expression = assertLength(
    conditions ? `(!(${conditions}) || (${body}))` : `(${body})`,
    shape,
  );
  context.conforms.set(memo, expression);
  return expression;
}

/** A boolean expression: `variable` meets the conditions of the shape, or undefined without any. */
function compileConditions(
  context: QueryContext,
  shape: ShapeModel,
  variable: string,
): string | undefined {
  if (shape.conditions.length === 0) return undefined;
  return shape.conditions
    .map((key) => compileConforms(context, key, variable))
    .join(" && ");
}

/** A pattern binding `focus` to the nodes one target selects. */
function compileTarget(
  context: QueryContext,
  shape: ShapeModel,
  target: TargetModel,
  focus: string,
): string {
  const any = createVariable(context);
  switch (target.kind) {
    case "node":
      return `VALUES ${focus} { ${formatTerm(target.node)} }`;
    case "class":
      return `${focus} <${RDF_TYPE}>/<${RDFS_SUBCLASS_OF}>* <${target.class}>`;
    case "subjectsOf":
      return `${focus} <${target.predicate}> ${any}`;
    case "objectsOf":
      return `${any} <${target.predicate}> ${focus}`;
    case "where": {
      const other = createVariable(context);
      return `{ { ${focus} ${any} ${other} } UNION { ${other} ${any} ${focus} } }
        FILTER(${compileConforms(context, target.shape, focus)})`;
    }
    default:
      return `${focus} <${SH}shape> ${formatTerm(shape.term)}`;
  }
}

/** A pattern binding `focus` to the targets the shape declares itself, or undefined without any. */
function compileOwnTargets(
  context: QueryContext,
  shape: ShapeModel,
  focus: string,
): string | undefined {
  if (shape.targets.length === 0) return undefined;
  return shape.targets
    .map((target) => `{ ${compileTarget(context, shape, target, focus)} }`)
    .join(" UNION ");
}

/** A pattern binding a focus variable, with the variables that tell its routes apart. */
interface FocusBlock {
  pattern: string;
  /** The focus variables of the parent shapes along each route. */
  keys: string[];
}

/**
 * The focus nodes of a shape that meet its conditions: its own targets,
 * and, for each active shape that has it as `sh:property`, the value nodes
 * of that shape's focus nodes. Each route is a validation of its own, so a
 * node reached twice is validated twice, as SHACL asks; the parent focus
 * variables are returned as keys to keep those validations apart.
 * Undefined when the shape has no focus node at all.
 */
function compileFocusBlock(
  context: QueryContext,
  shape: ShapeModel,
  focus: string,
  restrict: boolean,
): FocusBlock | undefined {
  const subset =
    restrict && context.options.focus
      ? `VALUES ${focus} { ${context.options.focus.map((iri) => `<${iri}>`).join(" ")} }`
      : "";
  const own = compileOwnTargets(context, shape, focus);
  // The store's validation report lives in its default graph; its nodes are
  // never focus nodes, so a run never validates a report.
  const notReport = `FILTER(!isIRI(${focus}) || !STRSTARTS(STR(${focus}), "${VALIDATION_GRAPH}#"))`;
  const branches: FocusBlock[] = own
    ? [
        {
          pattern: `{ SELECT DISTINCT ${focus} WHERE { ${own} ${subset} ${notReport} } }`,
          keys: [],
        },
      ]
    : [];
  for (const parent of context.parents.get(shape.key) ?? []) {
    if (parent.deactivated) continue;
    const parentFocus = createVariable(context);
    const block = compileFocusBlock(context, parent, parentFocus, false);
    if (!block) continue;
    const keys = [parentFocus, ...block.keys];
    branches.push({
      pattern: `{ SELECT DISTINCT ${focus} ${keys.join(" ")} WHERE { ${block.pattern}
        LATERAL { ${compileValueNodes(context, parent, parentFocus, focus)} } ${subset} } }`,
      keys,
    });
  }
  if (branches.length === 0) return undefined;
  const conditions = compileConditions(context, shape, focus);
  return {
    pattern: `${branches.map((branch) => `{ ${branch.pattern} }`).join(" UNION ")}${conditions ? ` FILTER(${conditions})` : ""}`,
    keys: branches.flatMap((branch) => branch.keys),
  };
}

/** Creates what a constraint compiler sees while compiling inside a shape. */
function createScope(
  context: QueryContext,
  shape: ShapeModel,
  focus: string,
): CompileScope {
  const bindValueNodes = (): ValueNodes => {
    if (!shape.path) return { pattern: "", variable: focus };
    const variable = createVariable(context);
    return {
      pattern: `{ ${compileValueNodes(context, shape, focus, variable)} }`,
      variable,
    };
  };
  return {
    focus,
    shape,
    createVariable: () => createVariable(context),
    bindValueNodes,
    isValueNode: (variable) => {
      const nodes = bindValueNodes();
      return `EXISTS { ${nodes.pattern} FILTER(sameTerm(${nodes.variable}, ${variable})) }`;
    },
    compileConforms: (key, variable) => compileConforms(context, key, variable),
    compileTargets: (key, variable) => {
      const target = context.shapes.get(key);
      return (
        (target && compileOwnTargets(context, target, variable)) ??
        "FILTER(false)"
      );
    },
    compilePath,
    formatTerm: formatSparqlTerm,
  };
}

/** Compiles the queries of one shape that has focus nodes. */
function compileShape(
  createContext: (root: ShapeModel) => QueryContext,
  shape: ShapeModel,
): CompiledQuery[] {
  const queries: CompiledQuery[] = [];
  const focus = `?${VARIABLE_PREFIX}focus`;
  if (!compileFocusBlock(createContext(shape), shape, focus, true)) return [];

  const core = shape.constraints.filter((constraint) => !constraint.source);
  if (core.length > 0) {
    const context = createContext(shape);
    const block = compileFocusBlock(context, shape, focus, true) as FocusBlock;
    const scope = createScope(context, shape, focus);
    let keyCount = 0;
    const branches = core.map((constraint, index) => {
      const violation = constraint.compile(scope);
      const keys = violation.keys ?? [];
      keyCount = Math.max(keyCount, keys.length);
      const binds = [
        `BIND(${index} AS ${RESULT_VARIABLES.constraint})`,
        violation.value
          ? `BIND(${violation.value} AS ${RESULT_VARIABLES.value})`
          : "",
        violation.path
          ? `BIND(${violation.path} AS ${RESULT_VARIABLES.path})`
          : "",
        ...keys.map(
          (key, position) =>
            `BIND(${key} AS ${RESULT_VARIABLES.key(position)})`,
        ),
      ];
      return `{ ${violation.pattern} ${binds.join(" ")} }`;
    });
    const projection = [
      focus,
      ...block.keys,
      RESULT_VARIABLES.constraint,
      RESULT_VARIABLES.value,
      RESULT_VARIABLES.path,
      ...Array.from({ length: keyCount }, (_, position) =>
        RESULT_VARIABLES.key(position),
      ),
    ].join(" ");
    queries.push({
      query: assertLength(
        `SELECT DISTINCT ${projection} WHERE { ${block.pattern} LATERAL { ${branches.join(" UNION ")} } }`,
        shape,
      ),
      shape,
      focus: focus.slice(1),
      constraints: core,
      kind: "core",
    });
  }

  for (const constraint of shape.constraints.filter(
    (candidate) => candidate.source,
  )) {
    const context = createContext(shape);
    const block = compileFocusBlock(context, shape, focus, true) as FocusBlock;
    const violation = constraint.compile(createScope(context, shape, focus));
    queries.push({
      query: assertLength(
        `SELECT * WHERE { ${block.pattern} LATERAL { ${violation.pattern} } }`,
        shape,
      ),
      shape,
      focus: focus.slice(1),
      constraints: [constraint],
      kind: "sparql",
    });
  }
  return queries;
}

/**
 * The query that finds whether a nested `sh:sparql` constraint reports a
 * failure. Its shape is inlined as a conformance check, which cannot carry
 * the failure out, so the constraint is also run on its own, for any focus
 * node, once its root shape has a focus node.
 */
function compileProbe(
  createContext: (root: ShapeModel) => QueryContext,
  probe: FailureProbe,
): CompiledQuery {
  const context = createContext(probe.root);
  const rootFocus = `?${VARIABLE_PREFIX}focus`;
  const block = compileFocusBlock(
    context,
    probe.root,
    rootFocus,
    true,
  ) as FocusBlock;
  const focus = createVariable(context);
  const { pattern } = probe.constraint.compile(
    createScope(context, probe.shape, focus),
  );
  return {
    query: `SELECT ${focus} WHERE { { SELECT ${rootFocus} WHERE { ${block.pattern} } LIMIT 1 }
      ${pattern} FILTER(sameTerm(?failure, true)) } LIMIT 1`,
    shape: probe.shape,
    focus: focus.slice(1),
    constraints: [probe.constraint],
    kind: "failure",
  };
}

/** Refuses a focus IRI that a query cannot name between angle brackets. */
function assertFocusIri(iri: string): void {
  const unsafe = [...iri].some(
    (character) => character <= " " || '<>"{}|^`\\'.includes(character),
  );
  if (unsafe) {
    throw new Error(
      `SHACL: the focus node ${JSON.stringify(iri)} is not an IRI a query can name`,
    );
  }
}

/**
 * Compile the shapes to the SPARQL queries that find every validation
 * result. Each active shape with focus nodes gets one query for its core
 * constraints and one per `sh:sparql` constraint. Shapes that other shapes
 * refer to are inlined as conformance checks, so the queries never recurse;
 * a nested `sh:sparql` constraint that can report a failure gets a query
 * of its own that looks for one.
 *
 * @throws When a focus IRI cannot be named in a query, or a query grows
 * longer than the compiler writes.
 */
export default function compileValidation(
  shapes: ShapesModel,
  options: CompileOptions,
): CompiledQuery[] {
  for (const iri of options.focus ?? []) assertFocusIri(iri);
  const parents = new Map<string, ShapeModel[]>();
  for (const shape of shapes.values()) {
    for (const property of shape.properties) {
      parents.set(property, [...(parents.get(property) ?? []), shape]);
    }
  }
  const probes = new Map<ConstraintModel, FailureProbe>();
  const createContext = (root: ShapeModel): QueryContext => ({
    shapes,
    parents,
    options,
    next: { value: 0 },
    conforms: new Map(),
    root,
    probes,
  });
  const queries = [...shapes.values()]
    .filter((shape) => !shape.deactivated)
    .flatMap((shape) => compileShape(createContext, shape));
  return [
    ...queries,
    ...[...probes.values()].map((probe) => compileProbe(createContext, probe)),
  ];
}
