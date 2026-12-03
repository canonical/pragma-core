import type {
  ShaclPath,
  ShaclProfileName,
  Term,
  TermBinding,
} from "../types.js";

/** Runs a SPARQL SELECT and returns its rows with terms preserved. */
export type SelectRunner = (query: string) => TermBinding[];

/** A reifier on a shapes-graph triple, with the reified triple spelled out. */
export interface Reification {
  reifier: Term;
  subject: Term;
  predicate: string;
  object: Term;
}

/** In-memory index over the triples of a shapes graph. */
export interface GraphIndex {
  /** The objects of `subject predicate ?o`. */
  findObjects(subject: Term, predicate: string): Term[];
  /** The subjects of `?s predicate object`. */
  findSubjects(predicate: string, object: Term): Term[];
  /** Every subject that has a value for `predicate`. */
  findSubjectsWith(predicate: string): Term[];
  /** The reifiers of the triple `subject predicate object`. */
  findReifiers(subject: Term, predicate: string, object: Term): Term[];
}

/** A variable binding pattern for the value nodes of a shape. */
export interface ValueNodes {
  /** Group graph pattern that binds `variable` from the focus variable. */
  pattern: string;
  /** The variable holding each value node. */
  variable: string;
}

/**
 * The pattern a constraint compiles to: it matches once per validation
 * result, inside a scope where the focus variable is already bound.
 */
export interface Violation {
  pattern: string;
  /** Variable holding the result's `sh:value`. */
  value?: string;
  /** Variable holding an IRI that replaces the shape's path in the result. */
  path?: string;
  /** Further variables that tell results apart. */
  keys?: string[];
}

/** What a constraint compiler can ask about the shape it compiles in. */
export interface CompileScope {
  /** The focus variable, bound before the pattern runs. */
  focus: string;
  /** The shape that declares the constraint. */
  shape: ShapeModel;
  /** Returns a fresh variable name. */
  createVariable(): string;
  /** The value nodes of the shape, from the focus variable. */
  bindValueNodes(): ValueNodes;
  /** A boolean expression: the bound `variable` is a value node of the focus. */
  isValueNode(variable: string): string;
  /** A boolean expression: `variable` conforms to the shape with `key`. */
  compileConforms(key: string, variable: string): string;
  /** A pattern binding `variable` to the targets of the shape with `key`. */
  compileTargets(key: string, variable: string): string;
  /** The SPARQL property path of a SHACL path. */
  compilePath(path: ShaclPath): string;
  /** The SPARQL form of a term, or undefined for a blank node. */
  formatTerm(term: Term): string | undefined;
  /** Declares a prefix for the query being compiled. */
  declare(prefix: string, namespace: string): void;
}

/** A constraint read from a shape, ready to compile. */
export interface ConstraintModel {
  /** IRI of the constraint component. */
  component: string;
  severity: string;
  messages: Term[];
  /** Keys of the shapes this constraint refers to (for the recursion check). */
  references: string[];
  /** The node of a `sh:sparql` constraint. */
  source?: Term;
  compile(scope: CompileScope): Violation;
}

/** How a shape selects its focus nodes. */
export type TargetModel =
  | { kind: "node"; node: Term }
  | { kind: "class"; class: string }
  | { kind: "subjectsOf"; predicate: string }
  | { kind: "objectsOf"; predicate: string }
  | { kind: "where"; shape: string }
  | { kind: "explicit"; shape: string };

/** A shape read from the shapes graph. */
export interface ShapeModel {
  key: string;
  term: Term;
  path?: ShaclPath;
  targets: TargetModel[];
  constraints: ConstraintModel[];
  /** Keys of the shapes this shape has as `sh:property`. */
  properties: string[];
  /** Keys of the shapes a focus node must conform to for this shape to apply. */
  conditions: string[];
  deactivated: boolean;
  /** Constant value nodes added by `sh:values`. */
  values: Term[];
  /** Constant value nodes used by `sh:defaultValue` when there are none. */
  defaults: Term[];
}

/** The shapes of a shapes graph, by key. */
export type ShapesModel = Map<string, ShapeModel>;

/** A constraint a component reads from one shape, before annotations. */
export interface ConstraintDraft {
  component: string;
  /** The shapes-graph triples that declare the constraint, as predicate and object. */
  triples: Array<{ predicate: string; object: Term }>;
  references: string[];
  source?: Term;
  /** Messages the constraint itself declares, below reifier messages and above the shape's. */
  messages?: Term[];
  /** Severity the constraint itself declares, below a reifier's and above the shape's. */
  severity?: string;
  compile(scope: CompileScope): Violation;
}

/** What a component reader can ask while it reads one shape. */
export interface ReadScope {
  graph: GraphIndex;
  shape: Term;
  /** The path of the shape, if it is a property shape. */
  path?: ShaclPath;
  /** Key of a shape node (it becomes a shape of the model). */
  registerShape(term: Term): string;
  /** Members of a SHACL list, or undefined when the node is not one. */
  readList(term: Term): Term[] | undefined;
  /** Shapes that are the parents of the shape through `sh:property`. */
  readParents(): Term[];
  /** The IRIs a `sh:class`-like value stands for (one IRI, or a list where the profile allows it). */
  readUnion(term: Term): Term[];
  /** The path a property-pair value stands for (an IRI, or a path where the profile allows it). */
  readPairPath(term: Term): ShaclPath;
  /** The node kinds the profile knows. */
  nodeKinds: string[];
  /** The profile the shapes are read under. */
  profile: ShaclProfile;
}

/** Reads the constraints of one component from a shape. */
export interface ComponentDefinition {
  /** The predicates whose presence declares this component. */
  parameters: string[];
  read(scope: ReadScope): ConstraintDraft[];
}

/** Severity, messages and deactivation of one constraint. */
export interface Annotations {
  severity?: string;
  messages: Term[];
  deactivated: boolean;
}

/**
 * Everything that differs between SHACL versions. A validation picks one
 * profile and asks it; no other code knows which version it serves.
 */
export interface ShaclProfile {
  name: ShaclProfileName;
  components: ComponentDefinition[];
  /** Classes whose instances are shapes. */
  shapeClasses: string[];
  /** Predicates whose values are shapes. */
  shapeValued: string[];
  /** Predicates whose values are lists of shapes. */
  shapeListValued: string[];
  /** Predicates whose subjects are shapes because they declare targets. */
  targetPredicates: string[];
  /** Reads the targets of a shape. */
  readTargets(scope: ReadScope, implicitClass: boolean): TargetModel[];
  /** Whether a shape node is also a class that targets its own instances. */
  isImplicitClass(graph: GraphIndex, shape: Term): boolean;
  /** Reads the conditions of a shape. */
  readConditions(scope: ReadScope): Term[];
  /** Reads the constant `sh:values` and `sh:defaultValue` of a shape. */
  readValues(scope: ReadScope): { values: Term[]; defaults: Term[] };
  /** Annotations a constraint carries on the reifiers of its triples. */
  annotate(scope: ReadScope, triples: ConstraintDraft["triples"]): Annotations;
  /** Decides which severities make a node non-conforming. */
  resolveDisallowed(
    requested: string[] | undefined,
  ): (severity: string) => boolean;
  /** Prefix declarations that apply to a SPARQL query without `sh:prefixes`. */
  readDefaultPrefixes(graph: GraphIndex): Term[];
  /** Words a SPARQL constraint may not use. */
  forbiddenSparql: RegExp[];
  /** Reads a `sh:class`, `sh:datatype` or `sh:nodeKind` value as a set of IRIs. */
  readUnion(graph: GraphIndex, term: Term): Term[];
  /** Reads a property-pair parameter value as a path. */
  readPairPath(graph: GraphIndex, term: Term): ShaclPath;
  /** The node kinds `sh:nodeKind` may name. */
  nodeKinds: string[];
}
