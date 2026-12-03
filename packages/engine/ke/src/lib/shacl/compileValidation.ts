import type { ShaclPath, Term } from "../types.js";
import compilePath from "./compilePath.js";
import {
  RDF_TYPE,
  RDFS_SUBCLASS_OF,
  SH,
  VARIABLE_PREFIX,
} from "./constants.js";
import formatTerm from "./formatTerm.js";
import type {
  CompileScope,
  ConstraintModel,
  ShapeModel,
  ShapesModel,
  TargetModel,
  ValueNodes,
} from "./types.js";

/** One query of a validation, and how to read its rows back into results. */
export interface CompiledQuery {
  query: string;
  shape: ShapeModel;
  /** Name of the focus variable in the rows. */
  focus: string;
  /** The constraints the rows refer to: by index in `ke_c`, or the only one. */
  constraints: ConstraintModel[];
  /** True for a `sh:sparql` constraint, whose rows are the query's own solutions. */
  sparql: boolean;
}

/** Options of a compilation. */
export interface CompileOptions {
  /** Whether a severity makes a node non-conforming. */
  disallowed: (severity: string) => boolean;
  /** IRIs that restrict the focus nodes of every query. */
  focus?: string[];
}

/** State shared while one query is compiled: fresh variables and prefixes. */
interface QueryContext {
  shapes: ShapesModel;
  parents: Map<string, ShapeModel[]>;
  options: CompileOptions;
  next: { value: number };
  prefixes: Map<string, string>;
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

/** A pattern binding `into` to the nodes reached from `focus` by `path`. */
function compilePathPattern(
  path: ShaclPath,
  focus: string,
  into: string,
): string {
  // The store finds no zero-length match from a node absent from the data
  // (such as a literal focus node), so the zero-length step is spelt out.
  if (path.kind === "zeroOrMore" || path.kind === "zeroOrOne") {
    const step =
      path.kind === "zeroOrMore"
        ? `(${compilePath(path.path)})+`
        : compilePath(path.path);
    return `{ BIND(${focus} AS ${into}) } UNION { ${focus} ${step} ${into} }`;
  }
  return `${focus} ${compilePath(path)} ${into}`;
}

/** The value nodes of a shape from a bound focus variable, bound to `into`. */
function compileValueNodes(
  context: QueryContext,
  shape: ShapeModel,
  focus: string,
  into: string,
): string {
  if (!shape.path) return `BIND(${focus} AS ${into})`;
  const reached = compilePathPattern(shape.path, focus, into);
  const constants = (terms: Term[]) => terms.map(formatTerm).join(" ");
  if (shape.values.length > 0) {
    return `{ ${reached} } UNION { VALUES ${into} { ${constants(shape.values)} } }`;
  }
  if (shape.defaults.length > 0) {
    const any = createVariable(context);
    return `{ ${reached} } UNION { VALUES ${into} { ${constants(shape.defaults)} }
      FILTER NOT EXISTS { ${compilePathPattern(shape.path, focus, any)} } }`;
  }
  return reached;
}

/** A boolean expression: the bound `variable` conforms to the shape with `key`. */
function compileConforms(
  context: QueryContext,
  key: string,
  variable: string,
): string {
  const shape = context.shapes.get(key);
  if (!shape || shape.deactivated) return "true";
  const scope = createScope(context, shape, variable);
  const constraints = shape.constraints
    .filter((constraint) => context.options.disallowed(constraint.severity))
    .map((constraint) => `NOT EXISTS { ${constraint.compile(scope).pattern} }`);
  const properties = shape.properties.map((property) => {
    const { pattern, variable: value } = scope.bindValueNodes();
    return `NOT EXISTS { ${pattern} FILTER(!(${compileConforms(context, property, value)})) }`;
  });
  const body = [...constraints, ...properties].join(" && ") || "true";
  const conditions = compileConditions(context, shape, variable);
  return conditions ? `(!(${conditions}) || (${body}))` : `(${body})`;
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
  const branches: FocusBlock[] = own
    ? [
        {
          pattern: `{ SELECT DISTINCT ${focus} WHERE { ${own} ${subset} } }`,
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
    declare: (prefix, namespace) => {
      context.prefixes.set(prefix, namespace);
    },
  };
}

/** Prepends the prefixes declared while compiling. */
function withPrologue(context: QueryContext, query: string): string {
  const prologue = [...context.prefixes]
    .map(([prefix, namespace]) => `PREFIX ${prefix}: <${namespace}>`)
    .join("\n");
  return prologue ? `${prologue}\n${query}` : query;
}

/** Compiles the queries of one shape that has focus nodes. */
function compileShape(
  shapes: ShapesModel,
  parents: Map<string, ShapeModel[]>,
  options: CompileOptions,
  shape: ShapeModel,
): CompiledQuery[] {
  const createContext = (): QueryContext => ({
    shapes,
    parents,
    options,
    next: { value: 0 },
    prefixes: new Map(),
  });
  const queries: CompiledQuery[] = [];
  const focus = `?${VARIABLE_PREFIX}focus`;
  if (!compileFocusBlock(createContext(), shape, focus, true)) return [];

  const core = shape.constraints.filter((constraint) => !constraint.source);
  if (core.length > 0) {
    const context = createContext();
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
      query: withPrologue(
        context,
        `SELECT DISTINCT ${projection} WHERE { ${block.pattern} LATERAL { ${branches.join(" UNION ")} } }`,
      ),
      shape,
      focus: focus.slice(1),
      constraints: core,
      sparql: false,
    });
  }

  for (const constraint of shape.constraints.filter(
    (candidate) => candidate.source,
  )) {
    const context = createContext();
    const block = compileFocusBlock(context, shape, focus, true) as FocusBlock;
    const violation = constraint.compile(createScope(context, shape, focus));
    queries.push({
      query: withPrologue(
        context,
        `SELECT * WHERE { ${block.pattern} LATERAL { ${violation.pattern} } }`,
      ),
      shape,
      focus: focus.slice(1),
      constraints: [constraint],
      sparql: true,
    });
  }
  return queries;
}

/**
 * Compile the shapes to the SPARQL queries that find every validation
 * result. Each active shape with focus nodes gets one query for its core
 * constraints and one per `sh:sparql` constraint. Shapes that other shapes
 * refer to are inlined as conformance checks, so the queries never recurse.
 */
export default function compileValidation(
  shapes: ShapesModel,
  options: CompileOptions,
): CompiledQuery[] {
  const parents = new Map<string, ShapeModel[]>();
  for (const shape of shapes.values()) {
    for (const property of shape.properties) {
      parents.set(property, [...(parents.get(property) ?? []), shape]);
    }
  }
  return [...shapes.values()]
    .filter((shape) => !shape.deactivated)
    .flatMap((shape) => compileShape(shapes, parents, options, shape));
}
