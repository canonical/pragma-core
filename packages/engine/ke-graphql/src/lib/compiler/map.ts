// =============================================================================
// Pass 4 — Map: OntologyIR → MappedIR
//
// Pure. OWL names → GraphQL names (config + graphql:name overrides, has/is
// stripping, case convention, pluralization, collision resolution), range →
// field type specs, resolver template assignment, embeddable/interface
// interaction, synthetic inverse fields, standard-vocab fields, non-null
// promotion of required fields on a store that enforces its shapes.
// =============================================================================

import {
  type ClassNode,
  type CustomDatatypes,
  type Diagnostic,
  EMBEDDABLE_STRUCTURAL_FIELD_NAMES,
  type FieldTypeSpec,
  getLocalName,
  type MappedField,
  type MappedInterface,
  type MappedIR,
  type MappedType,
  type MappedUnion,
  type OntologyIR,
  type PassResult,
  type PropertyNode,
  RDF,
  RESERVED_TYPE_NAMES,
  type ResolverTemplate,
  resolveShapeSpec,
  SH,
  type ShapeSpec,
  STRUCTURAL_FIELD_NAMES,
  XSD_SCALARS,
} from "../shared/index.js";
import areAllImplementorsEmbeddable from "./areAllImplementorsEmbeddable.js";
import BidirectionalNameMap from "./BidirectionalNameMap.js";
import { DEFAULT_MODE, DEFAULT_PREFIXING } from "./constants.js";
import decidePromotion from "./decidePromotion.js";
import explainUnpinnedScalar from "./explainUnpinnedScalar.js";
import {
  camelize,
  pluralize,
  sanitizeGraphQLName,
  sanitizePrefixComponent,
  stripVerbPrefix,
} from "./nameMap.js";
import type { CustomMapping, SchemaPluginOptions } from "./types.js";

const PHASE = "map";

// The structural field-name sets (shared/constants.ts) are what wireRelay
// injects on every container in Pass 6. An ontology property that maps onto
// one of them is DROPPED with an M005 error rather than renamed: a same-named
// ontology field would take the structural field's slot in the merged map and
// break the Node interface at validateSchema — silently, because the merge
// keeps the first POSITION but the last VALUE.

/** The remedy that always works, whatever the collision: rename one side. */
const RENAME_REMEDY =
  'add a custom mapping (mappings: { "<iri>": { graphqlName: "…" } })';

/**
 * The M005 remedy set — named in the M005 message.
 *
 * `prefixing: "all"` ALWAYS clears an M005: the structural names the compiler
 * owns (`uri`, `_meta`) carry no namespace prefix, so prefixing every
 * generated field moves the ontology's claimant off the structural slot for
 * good (`ex:uri` → `exUri`).
 */
const STRUCTURAL_COLLISION_REMEDIES = `${RENAME_REMEDY} or namespace-prefix every field with prefixing: "all"`;

/**
 * The M001 field-collision remedy set — named in the M001 message.
 *
 * `prefixing: "all"` is NOT a schema-wide remedy here. It moves each field
 * into ITS OWN property's namespace prefix, which separates two claimants
 * only when their IRIs sit in DIFFERENT namespaces (`ex:name` + `ds:name` →
 * `exName` + `dsName`). Two same-namespace IRIs take the same prefix and
 * collide again — `ex:name` and `ex:hasName` both strip to `name` and both
 * become `exName` — so that case needs the rename.
 */
const FIELD_COLLISION_REMEDIES = `${RENAME_REMEDY}; prefixing: "all" resolves it only when the two IRIs are in different namespaces (same-namespace claimants take the same prefix and collide again)`;

interface MapperState {
  ir: OntologyIR;
  options: SchemaPluginOptions;
  diagnostics: Diagnostic[];
  nameMap: BidirectionalNameMap;
  typeNames: Map<string, string>; // class URI → resolved GraphQL type name
  /** The store enforces its shapes: required fields may be non-null. */
  validatedStore: boolean;
  custom: CustomDatatypes;
}

/** Find the custom mapping for a URI (full-IRI key first, prefixed key second). */
const findMapping = (
  state: MapperState,
  uri: string,
): CustomMapping | undefined => {
  const direct = state.options.mappings?.[uri];
  if (direct) {
    return direct;
  }
  const ns =
    state.ir.classes.get(uri)?.namespace ??
    state.ir.properties.get(uri)?.namespace;
  return ns
    ? state.options.mappings?.[`${ns}:${getLocalName(uri)}`]
    : undefined;
};

/** Resolve every class URI to its GraphQL type name with collision handling. */
const resolveTypeNames = (state: MapperState): void => {
  const taken = new Set<string>(RESERVED_TYPE_NAMES);
  const owners = new Map<string, string>(); // resolved name → first class URI
  // mode "explicit": only classes annotated graphql:expose true are
  // projected. A skipped class is never registered — exactly an
  // M001-dropped class downstream (no type, no root fields, tolerated by
  // every consumer of typeNames) — and A007 aggregates the whole dropped
  // set once, sorted, instead of one diagnostic per class.
  const explicit = (state.options.mode ?? DEFAULT_MODE) === "explicit";
  const outsideAllowlist: string[] = [];
  for (const node of state.ir.classes.values()) {
    if (explicit && state.ir.graphql.classes.get(node.uri)?.expose !== true) {
      outsideAllowlist.push(node.uri);
      continue;
    }
    // config ?? annotation, both with custom-name semantics: verbatim, never
    // auto-prefixed on a reserved collision (M001 instead of M004), always
    // M002-sanitized when illegal.
    const custom =
      findMapping(state, node.uri)?.graphqlName ??
      state.ir.graphql.classes.get(node.uri)?.name;
    let name = custom ?? getLocalName(node.uri);
    const sanitized = sanitizeGraphQLName(name);
    if (sanitized !== name) {
      state.diagnostics.push({
        severity: "warning",
        code: "M002",
        message: `class local name "${name}" is not a legal GraphQL name - sanitized to ${sanitized}`,
        source: node.uri,
        phase: PHASE,
      });
      name = sanitized;
    }
    if (taken.has(name) && !custom) {
      // Rule 6a: prefix with the PascalCased namespace prefix (M004 info).
      // The prefix is sanitized BEFORE composition: a legal Turtle prefix may
      // carry '-' or '.' ("ds-global"), which would mint an illegal GraphQL
      // type name if concatenated raw.
      const component = sanitizePrefixComponent(node.namespace);
      const prefixed =
        component.charAt(0).toUpperCase() + component.slice(1) + name;
      // The name is `taken` for one of two reasons, and they are not the same
      // finding. A compiler-reserved name (Query, Node, String, …) is the
      // compiler's own claim; another MAPPED class holding it is a fact about
      // the consumer's ontology, and naming only the renamed IRI would send
      // them looking for a reserved word that isn't there. `owners` already
      // carries the first claimant, so say which one it was.
      const holder = owners.get(name);
      state.diagnostics.push({
        severity: "info",
        code: "M004",
        message: holder
          ? `${holder} and ${node.uri} both map to type ${name} — renamed to ${prefixed}`
          : `type name ${name} collides with a reserved name — renamed to ${prefixed}`,
        source: node.uri,
        phase: PHASE,
      });
      name = prefixed;
    }
    if (taken.has(name)) {
      // Aligned with the field-level M001 policy: the message names both
      // claimants, and the LATER class is DROPPED — not registered at all —
      // so it can neither overwrite the first class at types.set nor poison
      // the name map. (The silent alternative registered both URIs to one
      // name and let the later class win.)
      const first = owners.get(name);
      state.diagnostics.push({
        severity: "error",
        code: "M001",
        message: first
          ? `${first} and ${node.uri} both map to type ${name} — the second class is DROPPED (not registered). To keep both, add a custom mapping (mappings: { "<iri>": { graphqlName: "…" } })`
          : `${node.uri} maps to the compiler-reserved type name ${name} — the class is DROPPED (not registered). To keep it, add a custom mapping (mappings: { "<iri>": { graphqlName: "…" } })`,
        source: node.uri,
        phase: PHASE,
      });
      continue;
    }
    taken.add(name);
    owners.set(name, node.uri);
    state.typeNames.set(node.uri, name);
    state.nameMap.set(node.uri, name);
  }
  if (explicit && outsideAllowlist.length > 0) {
    const sorted = [...outsideAllowlist].sort();
    state.diagnostics.push({
      severity: "info",
      code: "A007",
      message: `mode "explicit": ${sorted.length} class(es) outside the graphql:expose allowlist were not projected: ${sorted.join(", ")}`,
      phase: PHASE,
    });
  }
};

/**
 * Apply the `prefixing` policy to a generated field name: under
 * `prefixing: "all"` every field carries its property's namespace prefix
 * (`ex:uri` → `exUri`). That always clears an M005 (structural names carry no
 * prefix) but clears an M001 only across namespaces — see
 * FIELD_COLLISION_REMEDIES. The `"x"` fallback covers a predicate that is not
 * a known ontology property (a standard-vocab field's predicate, typically).
 *
 * The composed result is kept legal by sanitizing the prefix component
 * BEFORE concatenation (the field part was already sanitized upstream): a
 * legal Turtle prefix may carry '-' or '.' ("ds-global"), which raw
 * concatenation would smuggle past sanitizeGraphQLName into an illegal
 * GraphQL name. The capitalization rule is unchanged — the prefix keeps its
 * case, the field's first character is uppercased ("ds-global" + "x" →
 * "dsGlobalX").
 */
const applyPrefixing = (
  state: MapperState,
  owlUri: string,
  name: string,
): string => {
  if ((state.options.prefixing ?? DEFAULT_PREFIXING) !== "all") {
    return name;
  }
  const namespace = state.ir.properties.get(owlUri)?.namespace ?? "x";
  const prefix = sanitizePrefixComponent(namespace);
  return `${prefix}${name.charAt(0).toUpperCase()}${name.slice(1)}`;
};

/** Compute the GraphQL field name for a property. */
const computeFieldName = (
  state: MapperState,
  property: PropertyNode,
  isList: boolean,
): string => {
  const custom = findMapping(state, property.uri)?.graphqlName;
  if (custom) {
    return custom; // an explicit graphqlName is authoritative — never prefixed
  }
  const annotated = state.ir.graphql.properties.get(property.uri)?.name;
  if (annotated) {
    // graphql:name is verbatim like a config graphqlName — never pluralized,
    // never prefixed — but an illegal value is sanitized with the same M002
    // diagnose-and-fall-back the class path applies, so one ontology
    // compiles identically on every provider instead of dying at C003.
    const sanitized = sanitizeGraphQLName(annotated);
    if (sanitized !== annotated) {
      state.diagnostics.push({
        severity: "warning",
        code: "M002",
        message: `graphql:name "${annotated}" is not a legal GraphQL field name - sanitized to ${sanitized}`,
        source: property.uri,
        phase: PHASE,
      });
    }
    return sanitized;
  }
  let name = stripVerbPrefix(getLocalName(property.uri));
  if (isList) {
    name = pluralize(name);
  }
  return applyPrefixing(state, property.uri, sanitizeGraphQLName(name));
};

/** Compute the GraphQL field type spec for a property's resolved range. */
const computeFieldType = (
  state: MapperState,
  property: PropertyNode,
): FieldTypeSpec => {
  switch (property.range.kind) {
    case "scalar":
      return { kind: "scalar", name: property.range.graphqlScalar };
    case "class": {
      const name = state.typeNames.get(property.range.uri);
      return name ? { kind: "type", name } : { kind: "scalar", name: "String" };
    }
    case "union": {
      const name =
        property.range.name ??
        `${getLocalName(property.uri).charAt(0).toUpperCase()}${getLocalName(property.uri).slice(1)}Union`;
      // Abstract members expand to concrete descendants.
      const members: string[] = [];
      for (const member of property.range.members) {
        const node = state.ir.classes.get(member);
        if (!node) {
          continue;
        }
        if (node.isAbstract) {
          for (const sub of collectConcreteDescendants(state.ir, node)) {
            const subName = state.typeNames.get(sub);
            if (subName && !members.includes(subName)) {
              members.push(subName);
            }
          }
        } else {
          const memberName = state.typeNames.get(member);
          if (memberName && !members.includes(memberName)) {
            members.push(memberName);
          }
        }
      }
      // Sorted: an RDF list's members come back in no fixed order, and the
      // SDL must not change between two loads of the same sources.
      return { kind: "union", name, members: members.sort() };
    }
    case "unknown":
      return { kind: "scalar", name: "String" };
  }
};

/** Collect the URIs of a class's concrete (non-abstract) descendants, cycle-safe. */
const collectConcreteDescendants = (
  ir: OntologyIR,
  node: ClassNode,
): string[] => {
  const result: string[] = [];
  const visited = new Set<string>();
  const walk = (uri: string) => {
    if (visited.has(uri)) {
      return; // subClassOf cycles (B001) must not overflow the stack
    }
    visited.add(uri);
    const current = ir.classes.get(uri);
    if (!current) {
      return;
    }
    if (!current.isAbstract) {
      result.push(uri);
    }
    for (const sub of current.subclasses) {
      walk(sub);
    }
  };
  walk(node.uri);
  return result;
};

/** Is the property's range an embeddable class? */
const isEmbeddedRange = (state: MapperState, property: PropertyNode): boolean =>
  property.range.kind === "class" &&
  (state.ir.classes.get(property.range.uri)?.embeddable ?? false);

const RDF_LANG_STRING = `${RDF}langString`;

/** The GraphQL scalar a shape's sh:datatype reads as, when it names one. */
const scalarOfDatatype = (datatype: string): string | undefined =>
  datatype === RDF_LANG_STRING ? "String" : XSD_SCALARS[datatype];

/**
 * The field's type on one class once its shapes are read: the range's type,
 * with `sh:datatype` choosing the scalar where the ontology states no range,
 * and a single `sh:class` narrowing a singular object field to a subclass of
 * an abstract range (an interface the subclass's type implements). A
 * narrowing the type cannot express is left out with a V020 notice, given
 * once, on the class whose own shape states it. Contradictions between the
 * shapes and the range are V018 and V019 errors, raised by Pass 3.
 */
const computeShapedFieldType = (
  state: MapperState,
  property: PropertyNode,
  node: ClassNode,
  spec: ShapeSpec,
  singular: boolean,
  typeName: string,
): FieldTypeSpec => {
  const base = computeFieldType(state, property);
  const shaped = spec.datatype ? scalarOfDatatype(spec.datatype) : undefined;
  if (
    shaped &&
    (property.range.kind === "unknown" ||
      (property.range.kind === "scalar" && property.range.assumed))
  ) {
    return { kind: "scalar", name: shaped };
  }
  const range = property.range;
  const narrower = (spec.classes ?? []).filter(
    (uri) =>
      range.kind === "class" &&
      uri !== range.uri &&
      (state.ir.classes.get(uri)?.ancestors.includes(range.uri) ?? false),
  );
  if (range.kind !== "class" || narrower.length === 0) {
    return base;
  }
  const targetName = state.typeNames.get(narrower[0] as string);
  const expressible =
    narrower.length === 1 &&
    singular &&
    base.kind === "type" &&
    targetName !== undefined &&
    (state.ir.classes.get(range.uri) as ClassNode).isAbstract &&
    !isEmbeddedRange(state, property);
  if (expressible) {
    return { kind: "type", name: targetName as string };
  }
  if (property.classShapes.get(node.uri)?.classes?.length) {
    state.diagnostics.push({
      severity: "info",
      code: "V020",
      message: `${typeName}.${getLocalName(property.uri)}: sh:class ${narrower.map(getLocalName).join(", ")} narrows the range ${getLocalName(range.uri)}, which the field's type cannot express (it narrows one singular field whose range is abstract) — the field keeps type ${base.name}`,
      source: property.uri,
      phase: PHASE,
    });
  }
  return base;
};

/** The first text in the language asked for, else untagged, else the first. */
const pickText = (
  texts: readonly (readonly [string, string])[] | undefined,
): string | undefined =>
  (texts?.find(([, language]) => language === "en") ??
    texts?.find(([, language]) => language === "") ??
    texts?.at(0))?.[0];

/**
 * A field's description: the shape's sh:description, else the property's
 * definition, then one line of the limits the shapes state.
 */
const describeField = (
  property: PropertyNode,
  spec: ShapeSpec,
  list: boolean,
): string | undefined => {
  const limits = [
    list && spec.minCount !== undefined
      ? `At least ${spec.minCount} ${spec.minCount === 1 ? "value" : "values"}.`
      : undefined,
    list && spec.maxCount !== undefined
      ? `At most ${spec.maxCount} values.`
      : undefined,
    spec.oneOf ? `One of: ${spec.oneOf.join(", ")}.` : undefined,
    spec.pattern ? `Pattern: ${spec.pattern}.` : undefined,
    spec.minLength !== undefined
      ? `At least ${spec.minLength} ${spec.minLength === 1 ? "character" : "characters"}.`
      : undefined,
    spec.maxLength !== undefined
      ? `At most ${spec.maxLength} ${spec.maxLength === 1 ? "character" : "characters"}.`
      : undefined,
  ].filter((line) => line !== undefined);
  const prose = pickText(spec.descriptions) ?? property.definition;
  const parts = [prose, limits.length > 0 ? limits.join(" ") : undefined];
  const text = parts.filter((part) => part !== undefined).join("\n\n");
  return text === "" ? undefined : text;
};

/** Choose the resolver template for a field from its kind, cardinality, and type. */
const chooseTemplate = (
  property: PropertyNode,
  singular: boolean,
  embedded: boolean,
  fieldType: FieldTypeSpec,
): ResolverTemplate => {
  // Decide from the RESOLVED type: an object property whose range fell back
  // to String (unknown range, B003) must resolve its URI values as strings,
  // not hand Connection shapes to a String field.
  if (property.kind !== "object" || fieldType.kind === "scalar") {
    return singular ? "datatype" : "datatype-list";
  }
  if (embedded) {
    return singular ? "embedded-singular" : "embedded-list";
  }
  return singular ? "object-singular" : "object-list";
};

const SH_IRI = `${SH}IRI`;
const SH_BLANK_NODE = `${SH}BlankNode`;

/**
 * Why a value an instance of `classUri` may have no type the schema can
 * return, or undefined when every instance has one: every class under it
 * (itself included) must be concrete and projected, and no subclass axiom
 * may put an undeclared class under it, since SHACL counts an instance of
 * any subclass and the loader resolves only declared, concrete, projected
 * classes.
 */
const explainUntypable = (
  state: MapperState,
  classUri: string,
): string | undefined => {
  const under = [...state.ir.classes.values()].filter(
    (node) => node.uri === classUri || node.ancestors.includes(classUri),
  );
  const abstract = under.find((node) => node.isAbstract);
  if (abstract) {
    return `${getLocalName(abstract.uri)} is abstract, so a value typed only with it has no type to return; name a concrete class in sh:class`;
  }
  const hidden = under.find((node) => !state.typeNames.has(node.uri));
  if (hidden) {
    return `${getLocalName(hidden.uri)} is not projected, so a value typed with it has no type to return; name a projected class in sh:class`;
  }
  // An undeclared class is never one of `under`, so the first axiom that
  // reaches into it names the problem; one below another is found as well,
  // since the upper one is found first.
  const reached = new Set(under.map((node) => node.uri));
  const stray = state.ir.extraction.undeclaredSubclasses.find((axiom) =>
    axiom.superclasses.some((superclass) => reached.has(superclass)),
  );
  if (stray) {
    return `${stray.subject === "_:" ? "a blank node" : getLocalName(stray.subject)} is a subclass of ${getLocalName(classUri)} that is not declared owl:Class, so a value typed with it has no type to return; declare it`;
  }
  return undefined;
};

/**
 * Why the shapes do not pin a singular field's values to a kind its
 * resolver always answers, or undefined when they do. A datatype field
 * needs an sh:datatype its scalar reads without a failing coercion; an
 * object field needs sh:nodeKind sh:IRI and an sh:class whose every
 * instance resolves to a type the field can return; an embedded field
 * needs sh:nodeKind sh:BlankNode and a concrete range.
 */
const explainUnpinned = (
  state: MapperState,
  property: PropertyNode,
  spec: ShapeSpec,
  fieldType: FieldTypeSpec,
  template: ResolverTemplate,
  lang: boolean,
): string | undefined => {
  if (fieldType.kind === "scalar") {
    return lang && spec.datatype !== undefined
      ? undefined
      : explainUnpinnedScalar(fieldType.name, spec.datatype, state.custom);
  }
  if (fieldType.kind === "union") {
    return "a union-typed field stays nullable: its members are decided per value";
  }
  /* v8 ignore next -- every type name was registered with its class in the name map, so the reverse lookup always resolves */
  const rangeUri = state.nameMap.toOWL(fieldType.name) ?? "";
  const range = state.ir.classes.get(rangeUri) as ClassNode;
  if (template === "embedded-singular") {
    if (range.isAbstract) {
      return `the range ${getLocalName(rangeUri)} is abstract; an embedded value needs a concrete type`;
    }
    return spec.nodeKind === SH_BLANK_NODE
      ? undefined
      : "add sh:nodeKind sh:BlankNode: the field answers its first blank-node value";
  }
  // The line a shape author writes to promote an object field.
  const line = `sh:property [ sh:path <${property.uri}> ; sh:minCount 1 ; sh:class <${rangeUri}> ; sh:nodeKind sh:IRI ]`;
  if (spec.nodeKind !== SH_IRI) {
    return `add sh:nodeKind sh:IRI (a blank node satisfies sh:class but has no IRI to load): ${line}`;
  }
  const candidates = (spec.classes ?? []).filter(
    (uri) =>
      uri === rangeUri ||
      (state.ir.classes.get(uri)?.ancestors.includes(rangeUri) ?? false),
  );
  if (candidates.length === 0) {
    return `add sh:class ${getLocalName(rangeUri)} or a subclass of it (without it a value may have no type the field can return): ${line}`;
  }
  const problems = candidates.map((uri) => explainUntypable(state, uri));
  return problems.includes(undefined) ? undefined : problems[0];
};

/** Build the MappedFields for one class (own + inherited). */
const buildFields = (
  state: MapperState,
  node: ClassNode,
  typeName: string,
): Map<string, MappedField> => {
  const fields = new Map<string, MappedField>();
  // The guard must protect exactly the fields Pass 6 will inject on THIS
  // container. For a concrete class that is decided by its own embeddable
  // flag; for an abstract class the interface's structural surface is decided
  // by whether ALL concrete implementors are embeddable (the same shared
  // predicate Pass 5 stores as InterfacePlan.embeddableOnly). Using the
  // class's own flag for interfaces fails both ways: an embeddable abstract
  // class with a non-embeddable subclass would let an ontology `uri` shadow
  // the injected `uri: ID!` (C003), and a non-embeddable abstract parent of
  // all-embeddable implementors would M005-drop a field its interface never
  // injects.
  const embeddableSurface = node.isAbstract
    ? areAllImplementorsEmbeddable(state.ir, node.uri)
    : node.embeddable;
  const structural = embeddableSurface
    ? EMBEDDABLE_STRUCTURAL_FIELD_NAMES
    : STRUCTURAL_FIELD_NAMES;

  const addField = (field: MappedField) => {
    // A silent rename is worse than a loud drop: the consumer's query breaks
    // either way, but only the drop tells them which IRI caused it.
    if (structural.has(field.graphqlName)) {
      state.diagnostics.push({
        severity: "error",
        code: "M005",
        message: `${field.owlUri} maps to ${typeName}.${field.graphqlName}, a structural field the compiler owns — the field is DROPPED. To keep it, ${STRUCTURAL_COLLISION_REMEDIES}`,
        source: field.owlUri,
        phase: PHASE,
      });
      return;
    }
    const existing = fields.get(field.graphqlName);
    if (existing) {
      state.diagnostics.push({
        severity: "error",
        code: "M001",
        message: `${existing.owlUri} and ${field.owlUri} both map to ${typeName}.${field.graphqlName} — the second is DROPPED. To keep both, ${FIELD_COLLISION_REMEDIES}`,
        source: field.owlUri,
        phase: PHASE,
      });
      return;
    }
    fields.set(field.graphqlName, field);
    state.nameMap.set(field.owlUri, field.graphqlName);
  };

  // Declared + inherited properties.
  for (const propertyUri of node.allProperties) {
    const property = state.ir.properties.get(propertyUri);
    if (!property || property.isAnnotation) {
      continue;
    }
    const spec = resolveShapeSpec(property, node.uri, node.ancestors);
    const { singular, omit } = spec;
    if (omit) {
      continue; // SHACL sh:maxCount 0 (V010)
    }
    const embedded = isEmbeddedRange(state, property);
    const list = !singular;
    const name = computeFieldName(state, property, list);
    const fieldType = computeShapedFieldType(
      state,
      property,
      node,
      spec,
      singular,
      typeName,
    );
    // mode "explicit": a field whose range class is compiled but NOT exposed
    // is OMITTED with A008 — not String-fallbacked, which would leak entity
    // IRIs as raw strings, and not fatal, because absence is this mode's
    // design and the drop is loud. A union field whose effective member set
    // emptied out (every member unexposed) is omitted the same way — an
    // empty union cannot compose. An unknown range (B003) keeps its String
    // fallback exactly as in every other mode.
    if ((state.options.mode ?? DEFAULT_MODE) === "explicit") {
      const unexposedRange =
        property.range.kind === "class" &&
        state.ir.classes.has(property.range.uri) &&
        !state.typeNames.has(property.range.uri)
          ? property.range.uri
          : undefined;
      const emptiedUnion =
        fieldType.kind === "union" && fieldType.members.length === 0;
      if (unexposedRange !== undefined || emptiedUnion) {
        state.diagnostics.push({
          severity: "warning",
          code: "A008",
          message:
            unexposedRange !== undefined
              ? `mode "explicit": ${typeName}.${name} is omitted — its range class ${unexposedRange} is not exposed (graphql:expose)`
              : `mode "explicit": ${typeName}.${name} is omitted — no member of its union range is exposed (graphql:expose)`,
          source: property.uri,
          phase: PHASE,
        });
        continue;
      }
    }
    // Non-null only on a store that enforces its shapes, by the rule in
    // decidePromotion; a required field that stays nullable there says why.
    const lang =
      singular &&
      fieldType.kind === "scalar" &&
      spec.datatype === RDF_LANG_STRING &&
      spec.uniqueLang === true;
    const template = chooseTemplate(property, singular, embedded, fieldType);
    const verdict = list
      ? undefined
      : decidePromotion({
          validatedStore: state.validatedStore,
          requirement: spec.requirement ?? "none",
          onEmbeddedType: node.embeddable || embeddableSurface,
          unpinned: explainUnpinned(
            state,
            property,
            spec,
            fieldType,
            template,
            lang,
          ),
        });
    if (
      state.validatedStore &&
      spec.required &&
      verdict !== undefined &&
      !verdict.nonNull
    ) {
      state.diagnostics.push({
        severity: "info",
        code: "M007",
        message: `${typeName}.${name} is required but stays nullable: ${verdict.reason}`,
        source: property.uri,
        phase: PHASE,
      });
    }
    // Declared owl:inverseOf pair: the ABox may assert either direction, so
    // each side resolves the union of forward + reverse assertions.
    // List sides switch to the inverse template; singular sides keep their
    // template but carry inverseOf for the reverse fallback.
    const declaredInverse =
      property.kind === "object" && fieldType.kind === "type" && !embedded
        ? property.inverse
        : undefined;
    addField({
      owlUri: property.uri,
      graphqlName: name,
      type: fieldType,
      nullable: !(verdict?.nonNull ?? false),
      list,
      resolverTemplate: declaredInverse && list ? "inverse" : template,
      propertyUri: property.uri,
      inverseOf: declaredInverse,
      description: describeField(property, spec, list),
      ...(lang ? { lang: true } : {}),
    });
  }

  // Synthetic + declared inverse fields (Template 4).
  for (const property of state.ir.properties.values()) {
    if (property.kind !== "object" || property.range.kind !== "class") {
      continue;
    }
    const rangeUri = property.range.uri;
    const appliesHere =
      rangeUri === node.uri || node.ancestors.includes(rangeUri);
    if (!appliesHere) {
      continue;
    }
    const synthetic = findMapping(state, property.uri)?.inverse;
    const declared = property.inverse
      ? state.ir.properties.get(property.inverse)
      : undefined;
    // Declared pairs: each side keeps its own forward field — the
    // dual-direction union happens in the resolver, not via an extra field.
    if (declared || !synthetic) {
      continue;
    }
    const name = synthetic.graphqlName;
    addField({
      owlUri: `${property.uri}#inverse`,
      graphqlName: name,
      type: {
        kind: "type",
        name: state.typeNames.get(property.domains[0] ?? "") ?? "Node",
      },
      nullable: false,
      list: true,
      resolverTemplate: "inverse",
      propertyUri: property.uri,
      inverseOf: property.uri,
    });
  }

  // Opt-in instance-level standard-vocab fields (deprecated — superseded by
  // the graphql:*From annotations). They share the prefixing policy and the
  // collision rules with every other field: no special case.
  const vocabFields = state.options.standardVocabFields?.[typeName];
  if (vocabFields) {
    for (const [predicate, name] of Object.entries(vocabFields)) {
      addField({
        owlUri: predicate,
        graphqlName: applyPrefixing(state, predicate, name),
        type: { kind: "scalar", name: "String" },
        nullable: true,
        list: false,
        resolverTemplate: "datatype",
        propertyUri: predicate,
      });
    }
  }

  return fields;
};

/**
 * Map the OntologyIR to the GraphQL-shaped MappedIR (Pass 4): resolved type
 * and field names, field type specs, resolver template assignments, and the
 * bidirectional name map. Pure.
 */
export default function map(
  ir: OntologyIR,
  options: SchemaPluginOptions = {},
): PassResult<MappedIR> {
  const diagnostics: Diagnostic[] = [];
  const state: MapperState = {
    ir,
    options,
    diagnostics,
    nameMap: new BidirectionalNameMap(),
    typeNames: new Map(),
    validatedStore: ir.extraction.validationMode === "enforce",
    custom: {
      bases: new Map(
        ir.extraction.datatypes.flatMap((datatype) =>
          datatype.baseType ? [[datatype.uri, datatype.baseType] as const] : [],
        ),
      ),
      unions: new Map(
        ir.extraction.datatypes.flatMap((datatype) =>
          datatype.members ? [[datatype.uri, datatype.members] as const] : [],
        ),
      ),
    },
  };

  // Report custom mappings that reference nothing (M003).
  for (const key of Object.keys(options.mappings ?? {})) {
    const full = ir.classes.has(key) || ir.properties.has(key);
    const prefixed = [...ir.classes.values(), ...ir.properties.values()].some(
      (n) => `${n.namespace}:${getLocalName(n.uri)}` === key,
    );
    if (!full && !prefixed) {
      diagnostics.push({
        severity: "warning",
        code: "M003",
        message: `custom mapping ${key} references no known class or property`,
        source: key,
        phase: PHASE,
      });
    }
  }

  resolveTypeNames(state);

  const types = new Map<string, MappedType>();
  const interfaces = new Map<string, MappedInterface>();
  const unions = new Map<string, MappedUnion>();

  for (const node of ir.classes.values()) {
    const typeName = state.typeNames.get(node.uri);
    if (!typeName) {
      continue; // M001-dropped class: never registered, never emitted
    }
    const fields = buildFields(state, node, typeName);
    // Field-name reverse lookups are scoped per type and served from
    // MappedType.fields (EntityMeta.field resolves through it) — the
    // global NameMap carries type names plus a best-effort property entry.

    if (node.isAbstract) {
      const parentInterfaces = node.ancestors
        .map((a) => state.typeNames.get(a))
        .filter((n): n is string => n !== undefined)
        .filter((n) => {
          /* v8 ignore next -- every resolved type name was registered in the name map alongside its URI, so the reverse lookup always resolves and the empty-string fallback is unreachable */
          const ownerUri = state.nameMap.toOWL(n) ?? "";
          return ir.classes.get(ownerUri)?.isAbstract;
        });
      interfaces.set(typeName, {
        owlUri: node.uri,
        graphqlName: typeName,
        parentInterfaces,
        fields,
      });
      continue;
    }

    // Embeddable types implement an ancestor interface only when that
    // interface itself is embeddable-safe (all implementors embeddable —
    // the same shared predicate that selects the structural guard).
    const implemented = node.ancestors
      .map((a) => ir.classes.get(a))
      .filter((a): a is ClassNode => Boolean(a?.isAbstract))
      .filter(
        (a) => !node.embeddable || areAllImplementorsEmbeddable(ir, a.uri),
      )
      .map((a) => state.typeNames.get(a.uri))
      .filter((n): n is string => n !== undefined);

    types.set(typeName, {
      owlUri: node.uri,
      graphqlName: typeName,
      interfaces: implemented,
      fields,
      embeddable: node.embeddable,
      namespace: node.namespace,
      singularName: camelize(typeName),
      pluralName: pluralize(camelize(typeName)),
    });
  }

  // An interface field is non-null only when every type and interface that
  // implements it is non-null there too: GraphQL lets an implementor narrow
  // `T` to `T!`, never widen `T!` to `T`. Repeated until nothing changes,
  // since an interface is itself an implementor of its parents.
  for (let changed = state.validatedStore; changed; ) {
    changed = false;
    for (const iface of interfaces.values()) {
      const implementors = [
        ...[...types.values()].filter((t) =>
          t.interfaces.includes(iface.graphqlName),
        ),
        ...[...interfaces.values()].filter((i) =>
          i.parentInterfaces.includes(iface.graphqlName),
        ),
      ];
      for (const field of iface.fields.values()) {
        const loose = implementors.find(
          (t) => t.fields.get(field.graphqlName)?.nullable !== false,
        );
        if (field.nullable || !loose) {
          continue;
        }
        field.nullable = true;
        changed = true;
        diagnostics.push({
          severity: "info",
          code: "M007",
          message: `${iface.graphqlName}.${field.graphqlName} is required but stays nullable: ${loose.graphqlName}, which implements it, keeps it nullable`,
          source: field.propertyUri,
          phase: PHASE,
        });
      }
    }
  }

  // Collect union specs from field types. A union name is single-occupancy
  // PER member set: two same-local-name properties on different types mint
  // the same synthesized "<Prop>Union" name, and letting the first
  // registration win silently would serve the second field with the wrong
  // members. Identical member sets share one union (an inherited field
  // appears on several containers — that is the normal case); a DIFFERENT
  // member set under an already-registered name is an M006 error and the
  // later definition is dropped.
  const memberKey = (members: readonly string[]): string =>
    [...members].sort().join(" | ");
  const unionSources = new Map<string, { owlUri: string; key: string }>();
  for (const container of [...types.values(), ...interfaces.values()]) {
    for (const field of container.fields.values()) {
      if (field.type.kind !== "union") {
        continue;
      }
      const existing = unionSources.get(field.type.name);
      if (!existing) {
        unionSources.set(field.type.name, {
          owlUri: field.owlUri,
          key: memberKey(field.type.members),
        });
        unions.set(field.type.name, {
          name: field.type.name,
          members: field.type.members,
        });
        diagnostics.push({
          severity: "info",
          code: field.type.name.endsWith("Union") ? "X003" : "X002",
          message: `union ${field.type.name} = ${field.type.members.join(" | ")}`,
          phase: PHASE,
        });
        continue;
      }
      if (existing.key !== memberKey(field.type.members)) {
        diagnostics.push({
          severity: "error",
          code: "M006",
          message: `union ${field.type.name} is minted by both ${existing.owlUri} (${existing.key}) and ${field.owlUri} (${memberKey(field.type.members)}) with different member sets — the later definition is DROPPED. To separate them, declare a named owl:unionOf class for one range (anonymous ranges synthesize the union name from the property's local name)`,
          source: field.owlUri,
          phase: PHASE,
        });
      }
    }
  }

  return {
    output: {
      types,
      interfaces,
      unions,
      nameMap: state.nameMap,
      namespaces: ir.namespaces,
      ir,
    },
    diagnostics,
  };
}
