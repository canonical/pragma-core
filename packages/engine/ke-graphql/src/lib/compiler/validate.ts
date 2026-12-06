// =============================================================================
// Pass 3 — Validate: OntologyIR → OntologyIR (+ diagnostics)
//
// Pure. Reads the IR and the Pass 1 probes, emits the V-series diagnostics.
// Never mutates the IR.
// =============================================================================

import {
  type ClassNode,
  type CustomDatatypes,
  type Diagnostic,
  getLocalName,
  isDatatypeWithin,
  type OntologyIR,
  type PassResult,
  RDF,
  resolveShapeSpec,
  XSD,
} from "../shared/index.js";
import isStandardVocab from "./isStandardVocab.js";

const PHASE = "validate";

/** A class is blank-node-only when it has instances but none are named. */
const isBlankOnly = (ir: OntologyIR, classUri: string): boolean => {
  const stats = ir.extraction.instanceStats.get(classUri);
  return stats !== undefined && stats.total > 0 && stats.named === 0;
};

/**
 * Validate the OntologyIR against the Pass 1 ABox probes (Pass 3): emits
 * the V-series diagnostics (blank-node-only classes, domainless properties,
 * asymmetric inverses, functional violations, SHACL specifics, …) without
 * mutating the IR. Pure.
 */
export default function validate(ir: OntologyIR): PassResult<OntologyIR> {
  const diagnostics: Diagnostic[] = [];
  const custom: CustomDatatypes = {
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
  };
  const push = (d: Omit<Diagnostic, "phase">) =>
    diagnostics.push({ ...d, phase: PHASE });

  for (const node of ir.classes.values()) {
    // V001 — blank-node-only class
    if (isBlankOnly(ir, node.uri)) {
      push({
        severity: "warning",
        code: "V001",
        message: `${getLocalName(node.uri)} instances are exclusively blank nodes — embeddable type`,
        source: node.uri,
      });
    }
    // V015 — class forced abstract (by mapping) yet has direct instances.
    // Those instances' only asserted type is now an interface, so they cannot
    // resolve and are filtered at runtime — the data contradicts the mapping.
    // (The automatic abstract heuristic can't trigger this: it only marks a
    // class abstract when it has zero instances.)
    // On a store that enforces its shapes, an instance the definitions
    // themselves give a class declared abstract would vanish from the
    // schema: that is known before any data loads, so it refuses the
    // compile. (An instance in the data refuses the store instead.)
    if (
      node.isAbstract &&
      ir.extraction.validationMode === "enforce" &&
      ir.extraction.definedInstances.some(([uri]) => uri === node.uri)
    ) {
      push({
        severity: "error",
        code: "V015",
        message: `${getLocalName(node.uri)} is declared abstract but the definitions give it a direct instance, which no type of the schema could serve — declare it graphql:abstract false, or give the instance a concrete subclass as its type`,
        source: node.uri,
      });
    } else if (
      node.isAbstract &&
      (ir.extraction.instanceStats.get(node.uri)?.total ?? 0) > 0
    ) {
      push({
        severity: "warning",
        code: "V015",
        message: `${getLocalName(node.uri)} is marked abstract but has ${ir.extraction.instanceStats.get(node.uri)?.total} direct instance(s) — those instances will not resolve (a store that enforces its shapes refuses to serve them)`,
        source: node.uri,
      });
    }
    // V016 — concrete class with subclasses (instantiable supertype). A field
    // typed as this class can hold a subclass instance, but graphql-js calls
    // no resolveType on a concrete object type, so the subclass's __typename
    // and fields are unreachable through it. Mark it abstract if it has no
    // direct instances; the interface+companion fix is a deferred option.
    if (!node.isAbstract && !node.embeddable && node.subclasses.length > 0) {
      push({
        severity: "warning",
        code: "V016",
        message: `${getLocalName(node.uri)} is a concrete type with ${node.subclasses.length} subclass(es) — values returned through a ${getLocalName(node.uri)} field expose only its own fields, not the subclass's`,
        source: node.uri,
      });
    }
    // V009 — cross-vocabulary subClassOf
    for (const parent of node.superclasses) {
      if (!ir.classes.has(parent) && isStandardVocab(parent)) {
        push({
          severity: "warning",
          code: "V009",
          message: `${getLocalName(node.uri)} subClassOf standard-vocabulary ${parent} — treated as root class`,
          source: node.uri,
        });
      } else if (!ir.classes.has(parent)) {
        push({
          severity: "warning",
          code: "B002",
          message: `${getLocalName(node.uri)} references unknown superclass ${parent}`,
          source: node.uri,
        });
      }
    }
  }

  for (const property of ir.properties.values()) {
    // B002 — unknown domain
    for (const domain of property.domains) {
      if (!ir.classes.has(domain) && !isStandardVocab(domain)) {
        push({
          severity: "warning",
          code: "B002",
          message: `${getLocalName(property.uri)} has unknown domain ${domain}`,
          source: property.uri,
        });
      }
    }
    // B003 — unknown range
    if (property.range.kind === "unknown") {
      push({
        severity: "warning",
        code: "B003",
        message: `${getLocalName(property.uri)} has unknown range ${property.range.raw} — mapped to String`,
        source: property.uri,
      });
    }
    // B004 — unknown inverse
    if (property.inverse && !ir.properties.has(property.inverse)) {
      push({
        severity: "warning",
        code: "B004",
        message: `${getLocalName(property.uri)} declares unknown inverse ${property.inverse}`,
        source: property.uri,
      });
    }
    // V002 — domainless
    if (property.domains.length === 0 && !property.isAnnotation) {
      push({
        severity: "warning",
        code: "V002",
        message: `${getLocalName(property.uri)} has no rdfs:domain — assigned to all ${property.namespace}: classes`,
        source: property.uri,
      });
    }
    // V003 — conflicting inverse declarations (A declares inverse B while
    // B declares inverse C). One-sided declarations are normal OWL and are
    // silently completed in Pass 2 — only contradictions warrant a warning.
    if (property.inverse) {
      const other = ir.properties.get(property.inverse);
      if (other && other.inverse !== property.uri) {
        push({
          severity: "warning",
          code: "V003",
          message: `asymmetric owl:inverseOf between ${getLocalName(property.uri)} and ${getLocalName(property.inverse)}`,
          source: property.uri,
        });
      }
    }
    // V004 — self-referential assertions
    if (ir.extraction.selfReferential.has(property.uri)) {
      push({
        severity: "warning",
        code: "V004",
        message: `${getLocalName(property.uri)} has a self-referential assertion in the data`,
        source: property.uri,
      });
    }
    // V005 — functional violations
    if (ir.extraction.functionalViolations.has(property.uri)) {
      push({
        severity: "warning",
        code: "V005",
        message: `functional property ${getLocalName(property.uri)} has multiple values on some instance`,
        source: property.uri,
      });
    }
    // V006 — boolean range (data stores strings; resolver coerces)
    if (
      property.range.kind === "scalar" &&
      property.range.xsd === `${XSD}boolean`
    ) {
      push({
        severity: "info",
        code: "V006",
        message: `${getLocalName(property.uri)} is xsd:boolean — resolver coerces string literals`,
        source: property.uri,
      });
    }
    // V007 — annotation property routed to TBox
    if (property.isAnnotation) {
      push({
        severity: "info",
        code: "V007",
        message: `annotation property ${getLocalName(property.uri)} routed to TBox schema`,
        source: property.uri,
      });
    }
    // V008 — custom datatype mapped to base scalar
    if (property.range.kind === "scalar" && property.range.customDatatype) {
      push({
        severity: "info",
        code: "V008",
        message: `custom datatype ${getLocalName(property.range.customDatatype)} mapped to ${property.range.graphqlScalar}`,
        source: property.uri,
      });
    }
    // V010/V011/V012/V017/V018/V019 — SHACL specifics, once per class whose
    // own shapes state them
    for (const [classUri, spec] of property.classShapes) {
      if (spec.omit) {
        push({
          severity: "warning",
          code: "V010",
          message: `${getLocalName(property.uri)} has sh:maxCount 0 on ${getLocalName(classUri)} — field omitted`,
          source: property.uri,
        });
      }
      // The conjunction over the class and its ancestors: a minimum above
      // the maximum is a requirement no instance can meet.
      const node = ir.classes.get(classUri);
      const merged = resolveShapeSpec(
        property,
        classUri,
        node?.ancestors ?? [],
      );
      if (
        merged.minCount !== undefined &&
        merged.maxCount !== undefined &&
        merged.minCount > merged.maxCount
      ) {
        push({
          severity: "error",
          code: "V017",
          message: `${getLocalName(property.uri)} on ${getLocalName(classUri)}: the shapes require at least ${merged.minCount} and at most ${merged.maxCount} values — no instance can conform`,
          source: property.uri,
        });
      }
      const range = property.range;
      // A literal's datatype against a literal range: a contradiction only
      // when no value can satisfy both, custom datatypes followed to their
      // base and union datatypes (either side, or an anonymous union range
      // of datatypes) to their members. Against an object range: a literal
      // is never an instance. A tagged literal against xsd:string, either
      // way round, satisfies neither strictly, but labels are routinely
      // typed so: a warning.
      const rangeDatatypes =
        range.kind === "scalar"
          ? [range.customDatatype ?? range.xsd]
          : range.kind === "union" &&
              !range.members.some((member) => ir.classes.has(member))
            ? range.members
            : range.kind === "unknown"
              ? [range.raw]
              : [];
      const pair = new Set([spec.datatype, ...rangeDatatypes]);
      const tagged = pair.has(`${RDF}langString`) && pair.has(`${XSD}string`);
      const checked =
        (range.kind === "scalar" && !range.assumed) ||
        (range.kind === "union" && rangeDatatypes.length > 0);
      const datatypeContradicts =
        spec.datatype !== undefined &&
        !tagged &&
        (range.kind === "class" ||
          (range.kind === "union" && rangeDatatypes.length === 0) ||
          (checked &&
            !rangeDatatypes.some((datatype) =>
              isDatatypeWithin(spec.datatype as string, datatype, custom),
            )));
      if (tagged) {
        push({
          severity: "warning",
          code: "V018",
          message: `${getLocalName(property.uri)} on ${getLocalName(classUri)}: sh:datatype ${getLocalName(spec.datatype as string)} against the range ${rangeDatatypes.map(getLocalName).join(" | ")}: a language-tagged literal is not an xsd:string, so no value satisfies both strictly — the field stays a String`,
          source: property.uri,
        });
      }
      if (datatypeContradicts) {
        push({
          severity: "error",
          code: "V018",
          message: `${getLocalName(property.uri)} on ${getLocalName(classUri)}: sh:datatype ${getLocalName(spec.datatype as string)} contradicts the range ${rangeDatatypes.length > 0 ? rangeDatatypes.map(getLocalName).join(" | ") : "of class values"}: no value can satisfy both — make the shape and the ontology agree`,
          source: property.uri,
        });
      }
      // sh:class on a literal range: no literal is an instance, a real
      // contradiction. On an unrelated class: an instance may be typed with
      // both (OWL classes overlap unless declared disjoint, and equivalent
      // classes are not read here), so it is a warning, not a refusal.
      const classes = spec.classes ?? [];
      if (classes.length > 0 && range.kind === "scalar" && !range.assumed) {
        push({
          severity: "error",
          code: "V019",
          message: `${getLocalName(property.uri)} on ${getLocalName(classUri)}: sh:class ${classes.map(getLocalName).join(", ")} on a property whose values are literals — no value can satisfy both`,
          source: property.uri,
        });
      }
      const unrelated = classes.filter((uri) => {
        if (range.kind !== "class" || uri === range.uri) {
          return false;
        }
        const target = ir.classes.get(uri);
        const rangeNode = ir.classes.get(range.uri) as ClassNode;
        return (
          target !== undefined &&
          !target.ancestors.includes(range.uri) &&
          !rangeNode.ancestors.includes(uri)
        );
      });
      if (unrelated.length > 0) {
        push({
          severity: "warning",
          code: "V019",
          message: `${getLocalName(property.uri)} on ${getLocalName(classUri)}: sh:class ${unrelated.map(getLocalName).join(", ")} is not related to the range ${getLocalName((range as { uri: string }).uri)} by subclassing — the field keeps the range's type`,
          source: property.uri,
        });
      }
    }
    const fromOr = ir.extraction.shaclConstraints.some(
      (c) => c.property === property.uri && c.fromOr,
    );
    if (fromOr) {
      push({
        severity: "info",
        code: "V011",
        message: `${getLocalName(property.uri)} constrained via sh:or — most permissive interpretation applied`,
        source: property.uri,
      });
    }
    const inConstraint = ir.extraction.shaclConstraints.find(
      (c) => c.property === property.uri && c.inValues?.length,
    );
    if (inConstraint) {
      push({
        severity: "info",
        code: "V012",
        message: `${getLocalName(property.uri)} has sh:in (${inConstraint.inValues?.join(", ")}) — served as ClassProperty.oneOf, no enum type`,
        source: property.uri,
      });
    }
    // V013 — multi-domain
    if (property.domains.length > 1) {
      push({
        severity: "warning",
        code: "V013",
        message: `${getLocalName(property.uri)} declares ${property.domains.length} domains — OWL means intersection; field generated on each`,
        source: property.uri,
      });
    }
  }

  // V014 — undeclared ABox predicates
  for (const predicate of ir.extraction.undeclaredPredicates) {
    push({
      severity: "info",
      code: "V014",
      message: `ABox predicate ${predicate} is not declared in any loaded TBox — no field generated`,
      source: predicate,
    });
  }

  return { output: ir, diagnostics };
}
