// =============================================================================
// Pass 1 — Extract: ke store → RawExtraction
//
// The only pass that touches the store. Fifteen SPARQL queries — nine TBox
// queries plus six ABox probes — and one description of the SHACL shapes
// from the knowledge engine, which is what keeps Passes 2–7 pure.
//
// The Q1…Q12 markers below number the extraction STEPS, not the queries: Q6
// (namespace discovery) runs in code and issues none, Q7 asks the engine to
// describe the shapes and issues no SPARQL of its own, Q5 and Q8 issue two
// each, and the
// graphql-vocabulary, annotation, and depth-guard probes carry no Q number at
// all. Two of the fifteen are conditional — Q11 runs only when the TBox
// declares an owl:FunctionalProperty, the annotation probe only when it
// declares an annotation property.
//
// Queries use absolute IRIs so they are independent of registered prefixes,
// and consume ke's term-preserving results (termBindings) so that NamedNodes,
// literals, and blank nodes are distinguishable.
// =============================================================================

import {
  DEFINITIONS_GRAPH,
  type SelectResult,
  type SPARQL,
  type Term,
  VALIDATION_GRAPH,
} from "@canonical/ke";
import {
  DEFAULT_LANG,
  type Diagnostic,
  GRAPHQL,
  GRAPHQL_TERMS,
  type GraphqlAnnotationRow,
  type GraphqlAnnotationValueKind,
  type InstanceStats,
  type PassResult,
  type QueryFn,
  type RawClass,
  type RawDatatype,
  type RawExtraction,
  type RawProperty,
  type RawPropertyKind,
  type RawShaclConstraint,
  type RawShapeGroup,
  type RawUnion,
  RDF_TYPE,
  RDFS_COMMENT,
  RDFS_LABEL,
  SH,
  SKOS_DEFINITION,
} from "../shared/index.js";
import {
  OWL_ANNOTATION_PROPERTY,
  OWL_CLASS,
  OWL_DATATYPE_PROPERTY,
  OWL_FUNCTIONAL_PROPERTY,
  OWL_INVERSE_OF,
  OWL_OBJECT_PROPERTY,
  OWL_ON_DATATYPE,
  OWL_UNION_OF,
  OWL_WITH_RESTRICTIONS,
  RDF_FIRST,
  RDF_REST,
  RDFS_DATATYPE,
  RDFS_DOMAIN,
  RDFS_RANGE,
  RDFS_SUBCLASS_OF,
  XSD_PATTERN,
} from "./constants.js";
import getNamespace from "./getNamespace.js";
import isStandardVocab from "./isStandardVocab.js";
import readShapeDescription from "./readShapeDescription.js";
import type { CompileSource } from "./types.js";

const PHASE = "extract";

/**
 * Run a SELECT and return its term-preserving rows, or [] plus an E001
 * diagnostic when the query fails or returns a non-SELECT result.
 *
 * @note Impure — executes a SPARQL query against the store through the
 * provided query function.
 */
const select = async (
  query: QueryFn,
  sparqlText: string,
  diagnostics: Diagnostic[],
  label: string,
): Promise<SelectResult["termBindings"]> => {
  try {
    const result = await query(sparqlText);
    if (result.type !== "select") {
      diagnostics.push({
        severity: "error",
        code: "E001",
        message: `${label}: expected SELECT result, got ${result.type}`,
        phase: PHASE,
      });
      return [];
    }
    return result.termBindings;
  } catch (error) {
    diagnostics.push({
      severity: "error",
      code: "E001",
      message: `${label}: ${error instanceof Error ? error.message : String(error)}`,
      phase: PHASE,
    });
    return [];
  }
};

/** Get a term's IRI when it is a NamedNode, undefined otherwise. */
const getNamedValue = (term: Term | undefined): string | undefined =>
  term?.termType === "NamedNode" ? term.value : undefined;

/** Get a term's lexical value when it is a Literal, undefined otherwise. */
const getLiteralValue = (term: Term | undefined): string | undefined =>
  term?.termType === "Literal" ? term.value : undefined;

/**
 * The text an entity is shown by, among the literals it has for one
 * predicate: the one tagged with the default language, else the untagged
 * one, else the least by (tag, value), so the same graph always gives the
 * same text whatever the store's row order. The same fallback the `lang`
 * argument of a value-per-language field uses.
 */
const pickText = (terms: readonly Term[]): string | undefined => {
  const keyOf = (term: Term & { termType: "Literal" }) => {
    const tag = term.language ?? "";
    const rank =
      tag.toLowerCase() === DEFAULT_LANG ? "0" : tag === "" ? "1" : "2";
    return `${rank}\u0000${tag}\u0000${term.value}`;
  };
  let best: string | undefined;
  let bestKey = "";
  for (const term of terms) {
    if (term.termType !== "Literal") {
      continue;
    }
    const key = keyOf(term);
    if (best === undefined || key < bestKey) {
      best = term.value;
      bestKey = key;
    }
  }
  return best;
};

/** Collects the literals of each entity for one predicate, by entity IRI. */
const collectTexts = () => {
  const texts = new Map<string, Term[]>();
  return {
    add: (uri: string, term: Term | undefined) => {
      if (term) {
        texts.set(uri, [...(texts.get(uri) ?? []), term]);
      }
    },
    pick: (uri: string) => pickText(texts.get(uri) ?? []),
  };
};

/** Set an entity's label and definition (else comment) from its collected texts. */
type Texts = Record<
  "labels" | "definitions" | "comments",
  ReturnType<typeof collectTexts>
>;

const createTexts = (): Texts => ({
  labels: collectTexts(),
  definitions: collectTexts(),
  comments: collectTexts(),
});

const applyTexts = (
  entry: { uri: string; label?: string; definition?: string },
  texts: Texts,
) => {
  const label = texts.labels.pick(entry.uri);
  const definition =
    texts.definitions.pick(entry.uri) ?? texts.comments.pick(entry.uri);
  if (label !== undefined) entry.label = label;
  if (definition !== undefined) entry.definition = definition;
};

/** Get a literal term parsed as a base-10 integer, undefined when not parseable. */
const getIntValue = (term: Term | undefined): number | undefined => {
  const value = getLiteralValue(term);
  if (value === undefined) {
    return undefined;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? undefined : parsed;
};

/**
 * Extract the TBox structure and ABox probes from a ke store as a
 * RawExtraction (Pass 1) — the only pipeline step that queries the store.
 *
 * @note Impure — executes the extraction SPARQL queries (eighteen; three of
 * them conditional) against the store and asks it to describe its shapes.
 */
export default async function extract(
  source: CompileSource,
): Promise<PassResult<RawExtraction>> {
  const diagnostics: Diagnostic[] = [];
  const query: QueryFn = (sparqlText) =>
    source.query(sparqlText as SPARQL<string>);
  const { prefixes } = source;

  // ── Q0: whether the definitions are told apart from the data ──
  // A store whose definitions were loaded into DEFINITIONS_GRAPH has its
  // classes and properties described there: their labels, definitions and
  // comments are read from that graph alone, so data that says something
  // about the same IRI (an individual sharing a property's IRI) changes no
  // description. Otherwise they are read from the whole store.
  let separated = false;
  try {
    const probe = await query(
      `ASK { GRAPH <${DEFINITIONS_GRAPH}> { ?s ?p ?o } }`,
    );
    separated = probe.type === "ask" && probe.result;
  } catch (error) {
    diagnostics.push({
      severity: "error",
      code: "E001",
      message: `Q0 definitions graph: ${error instanceof Error ? error.message : String(error)}`,
      phase: PHASE,
    });
  }
  const defs = (pattern: string): string =>
    separated ? `GRAPH <${DEFINITIONS_GRAPH}> { ${pattern} }` : pattern;

  // ── Q0b: definitions stated outside the definitions graph ──
  // With a definitions graph, the schema reads no definition from anywhere
  // else; each subject described there by the definitions vocabulary is
  // named, so the author sees what is ignored (a shape there still
  // validates the store; it never shapes the schema).
  if (separated) {
    const strayRows = await select(
      query,
      `SELECT DISTINCT ?subject ?described WHERE {
        ?subject ?p ?o .
        BIND(EXISTS { GRAPH <${DEFINITIONS_GRAPH}> { ?subject ?anyP ?anyO } } AS ?described)
        FILTER(?p IN (<${RDFS_SUBCLASS_OF}>, <${RDFS_DOMAIN}>, <${RDFS_RANGE}>, <${OWL_INVERSE_OF}>, <${OWL_ON_DATATYPE}>, <${OWL_UNION_OF}>)
          || STRSTARTS(STR(?p), "${SH}") || STRSTARTS(STR(?p), "${GRAPHQL}")
          || (sameTerm(?p, <${RDF_TYPE}>) && ?o IN (<${OWL_CLASS}>, <${OWL_OBJECT_PROPERTY}>, <${OWL_DATATYPE_PROPERTY}>, <${OWL_ANNOTATION_PROPERTY}>, <${OWL_FUNCTIONAL_PROPERTY}>, <${RDFS_DATATYPE}>)))
        FILTER NOT EXISTS { GRAPH <${DEFINITIONS_GRAPH}> { ?subject ?p ?o } }
        FILTER NOT EXISTS { GRAPH <${VALIDATION_GRAPH}> { ?subject ?p ?o } }
      } ORDER BY STR(?subject)`,
      diagnostics,
      "Q0b stray definitions",
    );
    const strays = new Map<string, boolean>();
    for (const row of strayRows) {
      const subject =
        row.subject?.termType === "NamedNode" ? row.subject.value : "_:";
      strays.set(
        subject,
        (strays.get(subject) ?? false) || row.described?.value === "true",
      );
    }
    for (const [subject, described] of strays) {
      diagnostics.push({
        severity: "warning",
        code: "V021",
        message: described
          ? `${subject} is described in the definitions graph and again outside it; what is said outside is ignored, by the schema and by validation alike`
          : `${subject === "_:" ? "a blank node" : subject} is described by the definitions vocabulary outside the definitions graph; the schema reads definitions from that graph only, so it ignores this (a shape there still validates the store)`,
        ...(subject === "_:" ? {} : { source: subject }),
        phase: PHASE,
      });
    }
  }

  // ── Q1: classes with labels, definitions, superclasses ──
  // Blank-node superclasses (owl:Restriction) are excluded with isIRI.
  const classRows = await select(
    query,
    `SELECT ?class ?label ?definition ?comment ?superclass WHERE {
      ${defs(`
      ?class <${RDF_TYPE}> <${OWL_CLASS}> .
      FILTER(isIRI(?class))
      OPTIONAL { ?class <${RDFS_LABEL}> ?label }
      OPTIONAL { ?class <${SKOS_DEFINITION}> ?definition }
      OPTIONAL { ?class <${RDFS_COMMENT}> ?comment }
      OPTIONAL { ?class <${RDFS_SUBCLASS_OF}> ?superclass . FILTER(isIRI(?superclass)) }
    `)}
    }`,
    diagnostics,
    "Q1 classes",
  );

  const classMap = new Map<string, RawClass>();
  const classTexts = createTexts();
  for (const row of classRows) {
    const uri = getNamedValue(row.class);
    if (!uri || isStandardVocab(uri)) {
      continue;
    }
    const entry = classMap.get(uri) ?? { uri, superclasses: [] };
    classTexts.labels.add(uri, row.label);
    classTexts.definitions.add(uri, row.definition);
    classTexts.comments.add(uri, row.comment);
    const superclass = getNamedValue(row.superclass);
    if (superclass && !entry.superclasses.includes(superclass)) {
      entry.superclasses.push(superclass);
    }
    classMap.set(uri, entry);
  }
  for (const entry of classMap.values()) {
    applyTexts(entry, classTexts);
  }

  // ── Q1b: subclass axioms on things that are not declared classes ──
  // sh:class counts an instance of any subclass, declared or not, while the
  // schema has a type only for a declared class. A blank-node subject is
  // recorded as "_:" (its label changes from load to load).
  const undeclaredRows = await select(
    query,
    `SELECT DISTINCT ?subject ?superclass WHERE {
      ${defs(`
      ?subject <${RDFS_SUBCLASS_OF}> ?superclass .
      FILTER(isIRI(?superclass))
      FILTER NOT EXISTS { ?subject <${RDF_TYPE}> <${OWL_CLASS}> }
    `)}
    }`,
    diagnostics,
    "Q1b undeclared subclasses",
  );
  const undeclared = new Map<string, Set<string>>();
  for (const row of undeclaredRows) {
    const subject =
      row.subject?.termType === "NamedNode" ? row.subject.value : "_:";
    const superclass = row.superclass?.value as string;
    undeclared.set(
      subject,
      (undeclared.get(subject) ?? new Set()).add(superclass),
    );
  }
  const undeclaredSubclasses = [...undeclared]
    .map(([subject, superclasses]) => ({
      subject,
      superclasses: [...superclasses].sort(),
    }))
    .sort(
      (a, b) => Number(a.subject > b.subject) - Number(a.subject < b.subject),
    );

  // ── Q1c: the instances the definitions themselves state, per class ──
  const definedRows = separated
    ? await select(
        query,
        `SELECT ?class (COUNT(?instance) AS ?total) (SUM(IF(isBlank(?instance), 0, 1)) AS ?named) WHERE {
          GRAPH <${DEFINITIONS_GRAPH}> { ?instance <${RDF_TYPE}> ?class }
          ?class <${RDF_TYPE}> <${OWL_CLASS}> .
          FILTER(isIRI(?class))
        } GROUP BY ?class ORDER BY ?class`,
        diagnostics,
        "Q1c defined instances",
      )
    : [];
  // The instances the definitions state: with a definitions graph, the
  // abstract and embeddable heuristics count these, never the data's.
  const definedInstances: Array<[string, InstanceStats]> = definedRows.map(
    (row) => [
      (row.class as Term).value,
      {
        total: getIntValue(row.total) as number,
        named: getIntValue(row.named) as number,
      },
    ],
  );

  // ── Q2: properties with kind, domains, ranges ──
  const propertyRows = await select(
    query,
    `SELECT ?prop ?kind ?label ?definition ?comment ?domain ?range WHERE {
      ${defs(`
      ?prop <${RDF_TYPE}> ?kind .
      VALUES ?kind { <${OWL_OBJECT_PROPERTY}> <${OWL_DATATYPE_PROPERTY}> <${OWL_ANNOTATION_PROPERTY}> }
      OPTIONAL { ?prop <${RDFS_LABEL}> ?label }
      OPTIONAL { ?prop <${SKOS_DEFINITION}> ?definition }
      OPTIONAL { ?prop <${RDFS_COMMENT}> ?comment }
      OPTIONAL { ?prop <${RDFS_DOMAIN}> ?domain }
      OPTIONAL { ?prop <${RDFS_RANGE}> ?range . FILTER(isIRI(?range)) }
    `)}
    }`,
    diagnostics,
    "Q2 properties",
  );

  const resolveKind = (kindUri: string | undefined): RawPropertyKind => {
    if (kindUri === OWL_DATATYPE_PROPERTY) {
      return "datatype";
    }
    if (kindUri === OWL_ANNOTATION_PROPERTY) {
      return "annotation";
    }
    return "object";
  };

  const propertyMap = new Map<string, RawProperty>();
  const propertyTexts = createTexts();
  for (const row of propertyRows) {
    const uri = getNamedValue(row.prop);
    if (!uri || isStandardVocab(uri)) {
      continue;
    }
    const entry = propertyMap.get(uri) ?? {
      uri,
      kind: resolveKind(getNamedValue(row.kind)),
      domains: [],
      ranges: [],
    };
    propertyTexts.labels.add(uri, row.label);
    propertyTexts.definitions.add(uri, row.definition);
    propertyTexts.comments.add(uri, row.comment);
    const domain = getNamedValue(row.domain);
    if (domain && !entry.domains.includes(domain)) {
      entry.domains.push(domain);
    }
    const range = getNamedValue(row.range);
    if (range && !entry.ranges.includes(range)) {
      entry.ranges.push(range);
    }
    propertyMap.set(uri, entry);
  }
  for (const entry of propertyMap.values()) {
    applyTexts(entry, propertyTexts);
  }

  // ── Q3: inverse declarations ──
  const inverseRows = await select(
    query,
    `SELECT ?prop ?inverse WHERE { ${defs(`?prop <${OWL_INVERSE_OF}> ?inverse`)} }`,
    diagnostics,
    "Q3 inverses",
  );
  const inverses = inverseRows.flatMap((row) => {
    const property = getNamedValue(row.prop);
    const inverse = getNamedValue(row.inverse);
    return property && inverse ? [{ property, inverse }] : [];
  });

  // ── Q4: functional property markers ──
  const functionalRows = await select(
    query,
    `SELECT ?prop WHERE { ${defs(`?prop <${RDF_TYPE}> <${OWL_FUNCTIONAL_PROPERTY}>`)} }`,
    diagnostics,
    "Q4 functionals",
  );
  const functionals = new Set(
    functionalRows.flatMap((row) => getNamedValue(row.prop) ?? []),
  );

  // ── Q5: custom datatypes ──
  // Keyed on the structural marker owl:onDatatype rather than the rdf:type:
  // the published cs: ontology types its datatype `a owl:Datatype` (a
  // non-standard term) while ds: uses `a rdfs:Datatype` — the restriction
  // structure is what actually identifies a custom datatype. The
  // owl:withRestrictions RDF list is walked with rdf:rest*/rdf:first so a
  // pattern facet is found at any list position.
  const datatypeRows = await select(
    query,
    `SELECT ?dt ?base ?pattern WHERE {
      ${defs(`
      ?dt <${OWL_ON_DATATYPE}> ?base .
      FILTER(isIRI(?dt))
      OPTIONAL {
        ?dt <${OWL_WITH_RESTRICTIONS}> ?list .
        ?list <${RDF_REST}>*/<${RDF_FIRST}> ?restriction .
        ?restriction <${XSD_PATTERN}> ?pattern .
      }
    `)}
    }`,
    diagnostics,
    "Q5 datatypes",
  );
  const datatypeMap = new Map<string, RawDatatype>();
  for (const row of datatypeRows) {
    const uri = getNamedValue(row.dt);
    if (!uri || isStandardVocab(uri)) {
      continue;
    }
    const entry = datatypeMap.get(uri) ?? { uri };
    entry.baseType ??= getNamedValue(row.base);
    entry.pattern ??= getLiteralValue(row.pattern);
    datatypeMap.set(uri, entry);
  }

  // Union datatypes (an rdfs:Datatype with owl:unionOf), whose members the
  // datatype check of Pass 3 weighs one by one.
  const unionDatatypeRows = await select(
    query,
    `SELECT ?dt ?member WHERE {
      ${defs(`
      ?dt <${RDF_TYPE}> <${RDFS_DATATYPE}> ;
          <${OWL_UNION_OF}> ?list .
      FILTER(isIRI(?dt))
      ?list <${RDF_REST}>*/<${RDF_FIRST}> ?member .
      FILTER(isIRI(?member))
    `)}
    }`,
    diagnostics,
    "Q5 union datatypes",
  );
  for (const row of unionDatatypeRows) {
    const uri = getNamedValue(row.dt) as string;
    const entry = datatypeMap.get(uri) ?? { uri };
    // Sorted: the store returns list members in no stable order here.
    entry.members = [
      ...(entry.members ?? []),
      getNamedValue(row.member) as string,
    ].sort();
    datatypeMap.set(uri, entry);
  }

  // ── graphql: vocabulary probe (no Q number, like the annotation probe) ──
  // Captures EVERY assertion whose predicate lives in the graphql: namespace,
  // unrecognized local names included — Pass 2 diagnoses those (A004) instead
  // of extraction silently dropping them. Capture is mode-independent: the
  // artifact must serve any projection mode at rebuild time. NamedNode and
  // Literal objects are both kept, with their kind; a blank-node object has
  // no stable identity to serialize and is dropped. Rows are deduplicated
  // (RDF set semantics: one fact, however many files assert it) and sorted by
  // (target, term, kind, value) so artifacts and messages are deterministic.
  const graphqlRows = await select(
    query,
    `SELECT ?target ?term ?value WHERE {
      ${defs(`
      ?target ?term ?value .
      FILTER(STRSTARTS(STR(?term), "${GRAPHQL}"))
    `)}
    }`,
    diagnostics,
    "graphql vocabulary assertions",
  );
  const graphqlByKey = new Map<string, GraphqlAnnotationRow>();
  for (const row of graphqlRows) {
    const target = getNamedValue(row.target);
    const term = getNamedValue(row.term);
    const iri = getNamedValue(row.value);
    const value = iri ?? getLiteralValue(row.value);
    if (!target || !term || value === undefined) {
      continue;
    }
    const kind: GraphqlAnnotationValueKind =
      iri !== undefined ? "iri" : "literal";
    graphqlByKey.set([target, term, kind, value].join("\u0000"), [
      target,
      term,
      value,
      kind,
    ]);
  }
  const graphqlAnnotations = [...graphqlByKey.entries()]
    // Keys are unique post-dedupe, so the two-way comparison is total.
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, row]) => row);

  // ── Q6: namespace discovery (in code, from Q1+Q2, cross-referenced with
  //        the annotation-declared prefixes and the store's registered
  //        prefixes) ──
  const namespaces = new Map<string, string>();
  const uriToPrefix = new Map<string, string>();
  for (const [prefix, ns] of Object.entries(prefixes)) {
    uriToPrefix.set(ns, prefix);
  }
  const discovered = new Set<string>();
  for (const uri of [...classMap.keys(), ...propertyMap.keys()]) {
    discovered.add(getNamespace(uri));
  }
  // graphql:prefix declarations, resolved to discovered namespaces: the
  // subject IRI itself when it IS a namespace, else subject + '#', else
  // subject + '/' (an ontology subject <…/ontology> declaring for
  // <…/ontology#>). Resolved here but NOT bound here: extraction is
  // mode-independent (the artifact must serve any projection mode at rebuild
  // time), and a declaration must not take effect under mode "auto", which
  // promises the annotations are never consulted. Pass 2 validates them and
  // binds them where the mode is known; all this map does below is DEFER the
  // synthetic-prefix warning for the namespaces whose answer may still be
  // waiting. A namespace with two DISTINCT declared prefixes resolves
  // nothing here — no arbitrary tiebreak; Pass 2 refuses that compile
  // (A001). Unresolvable subjects are Pass 2's A002.
  const declaredPrefixes = new Map<string, string>();
  const conflictedPrefixes = new Set<string>();
  for (const [target, term, value, kind] of graphqlAnnotations) {
    // An EMPTY declaration is not a declaration: "" would both discard the
    // registered prefix and then trip the `!prefix` synthetic fallback below,
    // so it is skipped here and the namespace resolves exactly as if the
    // assertion were absent. Pass 2 reports it (A003) — the two passes tell
    // one story about the malformed value.
    if (term !== GRAPHQL_TERMS.prefix || kind !== "literal" || value === "") {
      continue;
    }
    const ns = [target, `${target}#`, `${target}/`].find((candidate) =>
      discovered.has(candidate),
    );
    if (!ns) {
      continue;
    }
    const existing = declaredPrefixes.get(ns);
    if (existing !== undefined && existing !== value) {
      conflictedPrefixes.add(ns);
    }
    declaredPrefixes.set(ns, value);
  }
  for (const ns of conflictedPrefixes) {
    declaredPrefixes.delete(ns);
  }
  let anonymous = 0;
  const deferredSyntheticNamespaces: string[] = [];
  for (const ns of discovered) {
    let prefix = uriToPrefix.get(ns);
    if (!prefix) {
      prefix = `ns${anonymous++ || ""}`;
      // A DECLARED namespace may have an answer waiting: Pass 2 binds the
      // declaration over this placeholder in every mode that CONSULTS the
      // overlay, and warning about a synthetic nobody ends up using would be
      // noise. But whether it binds is a mode question and this pass is
      // mode-independent by construction, so the warning is DEFERRED, not
      // suppressed: Pass 2 raises it for every namespace the bound overlay
      // leaves on the placeholder. Under mode "auto" — which consults no
      // annotation — that is every one of them, and the operator hears about
      // the synthetic they actually got. Suppressing here instead made a
      // well-formed annotation strictly REDUCE diagnostic coverage.
      if (declaredPrefixes.has(ns)) {
        deferredSyntheticNamespaces.push(ns);
      } else {
        diagnostics.push({
          severity: "warning",
          code: "E001",
          message: `namespace ${ns} has no registered prefix — assigned synthetic "${prefix}". Register it in StoreConfig.prefixes: identity is the absolute IRI, but prefixes serve the singular lookup's prefixed-input convenience and display`,
          source: ns,
          phase: PHASE,
        });
      }
    }
    namespaces.set(ns, prefix);
  }

  // ── Q7: what the shapes say, as the knowledge engine reads them ──
  // The engine is the one reader of SHACL: the same reader validation runs,
  // so the schema and the validator agree on what is deactivated,
  // conditional or below sh:Violation.
  let shaclConstraints: RawShaclConstraint[] = [];
  let shapeGroups: RawShapeGroup[] = [];
  let shapesDigest: string | undefined;
  try {
    // Shapes found outside the definitions graph never shape the schema
    // (the store still validates with them).
    const description = await source.describeShapes(
      separated ? { graph: DEFINITIONS_GRAPH } : undefined,
    );
    const read = readShapeDescription(description);
    if (separated) shapesDigest = description.digest;
    shaclConstraints = read.constraints;
    shapeGroups = read.groups;
  } catch (error) {
    // A schema is never built from a partial reading of the shapes: one
    // shape the engine cannot read refuses the compile, naming it. (A store
    // that validates itself records the same failure as a failed run and
    // keeps serving its data; that is the store's concern, not the schema's.)
    diagnostics.push({
      severity: "error",
      code: "E001",
      message: `Q7 shapes: ${error instanceof Error ? error.message : String(error)} — the schema is not built from a partial reading of the shapes; fix the shape`,
      phase: PHASE,
    });
  }

  // ── Q8: union declarations (named classes and anonymous ranges) ──
  const unions: RawUnion[] = [];
  const namedUnionRows = await select(
    query,
    `SELECT ?class ?member WHERE {
      ${defs(`
      ?class <${RDF_TYPE}> <${OWL_CLASS}> ;
             <${OWL_UNION_OF}> ?list .
      FILTER(isIRI(?class))
      ?list <${RDF_REST}>*/<${RDF_FIRST}> ?member .
    `)}
    }`,
    diagnostics,
    "Q8 named unions",
  );
  const namedUnions = new Map<string, string[]>();
  for (const row of namedUnionRows) {
    const uri = getNamedValue(row.class);
    const member = getNamedValue(row.member);
    if (!uri || !member) {
      continue;
    }
    const members = namedUnions.get(uri) ?? [];
    members.push(member);
    namedUnions.set(uri, members);
  }
  for (const [uri, members] of namedUnions) {
    unions.push({ uri, members });
  }

  const anonUnionRows = await select(
    query,
    `SELECT ?property ?member WHERE {
      ${defs(`
      ?property <${RDFS_RANGE}> ?range .
      FILTER(isBlank(?range))
      ?range <${OWL_UNION_OF}> ?list .
      ?list <${RDF_REST}>*/<${RDF_FIRST}> ?member .
    `)}
    }`,
    diagnostics,
    "Q8 anonymous unions",
  );
  const anonUnions = new Map<string, string[]>();
  for (const row of anonUnionRows) {
    const property = getNamedValue(row.property);
    const member = getNamedValue(row.member);
    if (!property || !member) {
      continue;
    }
    const members = anonUnions.get(property) ?? [];
    members.push(member);
    anonUnions.set(property, members);
  }
  for (const [property, members] of anonUnions) {
    unions.push({ property, members });
  }

  // ── Q9: instance stats per class (abstract + embeddable detection) ──
  const statsRows = await select(
    query,
    `SELECT ?class (COUNT(?i) AS ?total) (SUM(IF(isBlank(?i), 0, 1)) AS ?named) WHERE {
      ?i <${RDF_TYPE}> ?class .
      FILTER(!STRSTARTS(STR(?class), "${SH}"))
    } GROUP BY ?class`,
    diagnostics,
    "Q9 instance stats",
  );
  const instanceStats = new Map<string, InstanceStats>();
  for (const row of statsRows) {
    const uri = getNamedValue(row.class);
    const total = getIntValue(row.total);
    if (!uri || total === undefined) {
      continue;
    }
    instanceStats.set(uri, { total, named: getIntValue(row.named) ?? 0 });
  }

  // ── Q10: self-referential assertions (V004) ──
  const selfRows = await select(
    query,
    `SELECT DISTINCT ?p WHERE { ?s ?p ?s }`,
    diagnostics,
    "Q10 self-referential",
  );
  const selfReferential = new Set(
    selfRows.flatMap((row) => getNamedValue(row.p) ?? []),
  );

  // ── Q11: functional property violations (V005) ──
  const functionalViolations = new Set<string>();
  if (functionals.size > 0) {
    const values = [...functionals].map((uri) => `<${uri}>`).join(" ");
    const violationRows = await select(
      query,
      `SELECT DISTINCT ?p WHERE {
        VALUES ?p { ${values} }
        ?s ?p ?o1 , ?o2 .
        FILTER(?o1 != ?o2)
      }`,
      diagnostics,
      "Q11 functional violations",
    );
    for (const row of violationRows) {
      const uri = getNamedValue(row.p);
      if (uri) {
        functionalViolations.add(uri);
      }
    }
  }

  // ── Q12: undeclared ABox predicates (V014) ──
  const predicateRows = await select(
    query,
    `SELECT DISTINCT ?p WHERE { ?s ?p ?o }`,
    diagnostics,
    "Q12 predicates",
  );
  const undeclaredPredicates = new Set<string>();
  for (const row of predicateRows) {
    const uri = getNamedValue(row.p);
    if (!uri || isStandardVocab(uri) || propertyMap.has(uri)) {
      continue;
    }
    // Predicates inside a declared namespace but missing from the TBox.
    if (namespaces.has(getNamespace(uri))) {
      undeclaredPredicates.add(uri);
    }
  }

  // ── Annotation assertions (acceptanceCriteria/completionGuidance).
  //    Extracted so the TBox schema is fully store-free at request time. ──
  const annotations = new Map<string, Map<string, string>>();
  const annotationProps = [...propertyMap.values()]
    .filter((prop) => prop.kind === "annotation")
    .map((prop) => prop.uri);
  if (annotationProps.length > 0) {
    const values = annotationProps.map((uri) => `<${uri}>`).join(" ");
    const rows = await select(
      query,
      `SELECT ?target ?prop ?value WHERE {
      ${defs(`
        VALUES ?prop { ${values} }
        ?target ?prop ?value .
    `)}
    }`,
      diagnostics,
      "annotation assertions",
    );
    for (const row of rows) {
      const target = getNamedValue(row.target);
      const prop = getNamedValue(row.prop);
      const value = getLiteralValue(row.value);
      if (!target || !prop || value === undefined) {
        continue;
      }
      const forTarget = annotations.get(target) ?? new Map<string, string>();
      forTarget.set(prop, value);
      annotations.set(target, forTarget);
    }
  }

  // ── Depth guard: blank nodes whose objects are themselves blank ──
  let deepBlankNesting = false;
  try {
    const deep = await query(
      `ASK { ?a ?p ?b . ?b ?q ?c . FILTER(isBlank(?b) && isBlank(?c)) }`,
    );
    deepBlankNesting = deep.type === "ask" && deep.result;
    if (deepBlankNesting) {
      diagnostics.push({
        severity: "warning",
        code: "E001",
        message:
          "blank nodes nest deeper than 1 level in the store — the entity loader's single-hop blank-node closure will truncate them; extend the closure depth",
        phase: PHASE,
      });
    }
  } catch (error) {
    diagnostics.push({
      severity: "error",
      code: "E001",
      message: `depth guard: ${error instanceof Error ? error.message : String(error)}`,
      phase: PHASE,
    });
  }

  return {
    output: {
      classes: [...classMap.values()],
      properties: [...propertyMap.values()],
      inverses,
      functionals,
      datatypes: [...datatypeMap.values()],
      namespaces,
      deferredSyntheticNamespaces,
      shaclConstraints,
      shapeGroups,
      unions,
      instanceStats,
      selfReferential,
      functionalViolations,
      undeclaredPredicates,
      annotations,
      deepBlankNesting,
      graphqlAnnotations,
      validationMode: source.validationMode,
      undeclaredSubclasses,
      definedInstances,
      definitionsGraph: separated,
      ...(shapesDigest === undefined ? {} : { shapesDigest }),
    },
    diagnostics,
  };
}
