// =============================================================================
// TBox schema (hand-written): Ontology, OntologyClass,
// ClassProperty, OntologyProperty, PropertyKind, EntityMeta, the typed
// connections the TBox lists are paged through, and the search root field.
//
// Value conventions:
//   Ontology        → NamespaceInfo
//   OntologyClass   → ClassNode (IR, or the frozen owl:Class meta-node)
//   OntologyProperty→ PropertyNode (IR)
//   ClassProperty   → { propertyUri, classUri, graphqlName? } (per-class scope)
//   EntityMeta      → EntityValue (the ABox parent, or the ClassNode adapter
//                     minted for OntologyClass._meta)
//
// Structural facts come from the frozen IR (resolver closures); only the
// instances connection and search hit the loaders.
//
// Every TBox list is a connection paged by `first`/`after`, in an order the
// contract states: superclasses nearest first then by IRI, subclasses and a
// namespace's classes and properties by IRI, a class's properties in field
// order.
// =============================================================================

import {
  GraphQLBoolean,
  GraphQLEnumType,
  type GraphQLFieldConfigMap,
  GraphQLFloat,
  GraphQLID,
  GraphQLInt,
  type GraphQLInterfaceType,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLString,
} from "graphql";
import { toPrefixed } from "../dataloader/uris.js";
import {
  type ConnectionArgs,
  connectionFromPage,
  connectionOfList,
  type DescriptiveChains,
  emptyConnection,
  type Lexical,
  paginateUriWindow,
  resolveLabel,
  resolveText,
  resolveTitle,
  selectDescriptiveChains,
  selectLexicals,
  toConnection,
  unwrapEntities,
} from "../resolver/index.js";
import {
  type ClassNode,
  CONNECTION_ARGS,
  type CompilerContext,
  compareCodePoints,
  DEFAULT_LANG,
  type EntityValue,
  getLocalName,
  LANG_ARGS,
  LIST_ARGS,
  type MappedIR,
  type NamespaceInfo,
  type PropertyNode,
  type RawText,
  RDFS_COMMENT,
  RDFS_LABEL,
  resolveShapeSpec,
  type ShapeSpec,
  SKOS_DEFINITION,
  type TripleSet,
} from "../shared/index.js";
import { buildSearchField, buildSlotsSchema } from "../slots/index.js";
import buildValidationSchema from "./buildValidationSchema.js";
import createClassLabelLoader from "./createClassLabelLoader.js";
import { OWL_CLASS_NODE, OWL_CLASS_PREFIXED } from "./metaClass.js";
import orderClassFields from "./orderClassFields.js";
import orderSuperclasses from "./orderSuperclasses.js";

/** The arguments of a TBox list: forward paging only. */
type ListArgs = Pick<ConnectionArgs, "first" | "after">;

/** IRI order: code-point, as the contract states for the TBox lists. */
const byUri = <T extends { uri: string }>(a: T, b: T): number =>
  compareCodePoints(a.uri, b.uri);

interface ClassPropertyValue {
  propertyUri: string;
  classUri: string;
  /**
   * The GraphQL field name this row answers to, when the producer already
   * knows it. `EntityMeta.field(name:)` does — it found the row BY that name
   * — and carrying it makes `field(name: X) { name }` return X by
   * construction rather than by a reverse lookup that can disagree. It can:
   * a synthetic inverse field (`mappings: { … inverse: { graphqlName } }`)
   * carries the FORWARD property's URI, so reversing propertyUri → field name
   * on the range class would answer with the forward field's name, or with
   * nothing. Producers that only know (class, property) leave it undefined and
   * the `name` resolver derives it.
   */
  graphqlName?: string;
}

/** The argument shape every descriptive resolver receives. */
interface LangArgs {
  lang?: string | null;
}

/**
 * Normalize the `lang` argument at the resolver boundary. LANG_ARGS defaults
 * `lang` to "en" only when the argument is OMITTED — an EXPLICIT `lang: null`
 * bypasses the default and reaches the resolver as null, where unguarded tag
 * matching would throw (a request-killing error on the non-null `title`).
 * Null and undefined both mean "the default chain", exactly as omission does.
 */
const resolveLang = (args: LangArgs): string => args.lang ?? DEFAULT_LANG;

/**
 * Get an annotation value on a property by the annotation property's local
 * name suffix. Annotation values live on PropertyNode (extracted in Pass 1)
 * — the TBox schema is fully store-free at request time. Matched by local
 * name so the convention works for any namespace's annotation properties.
 */
const getAnnotationValue = (
  property: PropertyNode,
  localSuffix: string,
): string | null => {
  for (const [uri, value] of property.annotations) {
    if (uri.endsWith(localSuffix)) {
      return value;
    }
  }
  return null;
};

/** The hand-written TBox types plus the root query fields that serve them. */
export interface TBoxSchema {
  ontology: GraphQLObjectType;
  ontologyClass: GraphQLObjectType;
  classProperty: GraphQLObjectType;
  ontologyProperty: GraphQLObjectType;
  entityMeta: GraphQLObjectType;
  queryFields: GraphQLFieldConfigMap<unknown, CompilerContext>;
  /**
   * Identity predicate for Node.resolveType: is this runtime value one of
   * THIS build's TBox ClassNodes (or the meta-class), i.e. an OntologyClass
   * parent? Identity-based on purpose — resolvers only ever hand out the IR's
   * own instances, so no ABox EntityValue can satisfy it by shape.
   */
  isClassNode(value: unknown): boolean;
}

/**
 * Build the hand-written TBox schema types (Ontology, OntologyClass,
 * ClassProperty, OntologyProperty, EntityMeta) and their root query fields
 * from the compiled IR. Resolvers read the frozen IR — only the instances
 * connection touches the store, through the context's loaders.
 */
export default function buildTBoxSchema(
  mapped: MappedIR,
  nodeInterface: GraphQLInterfaceType,
  nodeConnection: () => GraphQLObjectType,
  options: { pageInfo: GraphQLObjectType; explicit: boolean; report: boolean },
): TBoxSchema {
  const { ir } = mapped;
  const loadClassLabels = createClassLabelLoader();

  // Descriptive chains are computed ONCE per GraphQL type, here at build time:
  // selectDescriptiveChains walks a class's whole allProperties list, so
  // calling it inside a resolver would repeat that walk for every descriptive
  // field of every node of every page. Interfaces are chained alongside
  // concrete types: an embedded blank node typed only as an abstract class
  // carries that INTERFACE name on its EntityValue, and without a chain of its
  // own it would lose the tree's annotated heads. A typename that resolves to
  // no compiled class at all (the reserved "OntologyClass", the defensive
  // arms) reads the canonical tiers alone.
  const chainsByType = new Map<string, DescriptiveChains>();
  for (const type of [
    ...mapped.types.values(),
    ...mapped.interfaces.values(),
  ]) {
    chainsByType.set(
      type.graphqlName,
      selectDescriptiveChains(type.owlUri, ir),
    );
  }
  const fallbackChains = selectDescriptiveChains(undefined, ir);
  const getChainsFor = (typename: string): DescriptiveChains =>
    chainsByType.get(typename) ?? fallbackChains;

  // ── OntologyClass as a Node ──
  // The identity set behind Node.resolveType's TBox branch: exactly this
  // build's class nodes plus the meta-class. Membership is by identity, never
  // by shape — the resolvers only ever hand out these instances.
  const classNodeIdentities = new Set<unknown>(ir.classes.values());
  classNodeIdentities.add(OWL_CLASS_NODE);
  const isClassNode = (value: unknown): boolean =>
    classNodeIdentities.has(value);

  // Population guard: a class is projected when its URI resolves to a minted
  // type or interface. Under mode "explicit" a class outside the expose
  // allowlist stays browsable in the TBox (the browser is complete on
  // purpose), but its `instances`/`instanceCount` answer empty/0 —
  // `instanceCount` is DEFINED as the population `instances` paginates, and
  // an unprojected class's instances cannot be typed into the emitted
  // schema. In every other mode a compiled schema has all classes projected
  // (an unregistered class means a fatal M001), so the guard changes
  // nothing.
  const isProjected = (classUri: string): boolean => {
    const name = mapped.nameMap.toGraphQL(classUri);
    return (
      name !== undefined &&
      (mapped.types.has(name) || mapped.interfaces.has(name))
    );
  };

  // Every EntityMeta resolver takes an EntityValue parent. A ClassNode is
  // TBox IR, not an ABox value, so `OntologyClass._meta` adapts one into the
  // other: the node's own label/definition become literal triples under the
  // canonical predicates, and the existing descriptive-resolution chain
  // (title fallback, exact-tag-else-untagged language handling) treats them
  // exactly like asserted data. "OntologyClass" is a reserved type name, so
  // the typename can never collide with a generated type's chain entry — the
  // canonical fallback chains answer, which is precisely right here.
  // Minted values are remembered by identity so `_meta.type` can answer the
  // meta-class without trusting anything spoofable.
  const tboxMetaParents = new WeakSet<EntityValue>();
  const classNodeEntityValue = (
    node: ClassNode,
    labels: readonly Lexical[],
  ): EntityValue => {
    const triples: TripleSet = new Map();
    // ASSERTED labels only, every language of them, read from the store by
    // the same loader `category` reads (the IR keeps one label per class).
    // ClassNode.label carries a local-name fallback for display; minting it
    // as a triple would report every unlabelled class as curator-labelled and
    // collapse the label/title distinction the nullability exists to draw.
    // `title` stays total — it falls through to the IRI local name itself.
    if (labels.length > 0) {
      triples.set(
        RDFS_LABEL,
        labels.map((label) =>
          label.lang === ""
            ? { kind: "literal" as const, value: label.value }
            : {
                kind: "literal" as const,
                value: label.value,
                language: label.lang,
              },
        ),
      );
    }
    if (node.definition !== undefined) {
      triples.set(SKOS_DEFINITION, [
        { kind: "literal", value: node.definition },
      ]);
    }
    const value: EntityValue = {
      uri: node.uri,
      typename: "OntologyClass",
      triples,
    };
    tboxMetaParents.add(value);
    return value;
  };

  // ── The (class, property) → field name index ──
  // `ClassProperty.name` must return the SAME string EntityMeta.field(name:)
  // accepts, and that lookup is served from MappedType.fields, which Pass 4
  // keys by MappedField.graphqlName. So the index is built from the very same
  // maps, once, at build time — not recomputed from the naming rules, which
  // would be a second implementation free to drift.
  //
  // Keyed per CLASS because the name is a per-class fact, not a per-property
  // one: computeFieldName pluralizes from the cardinality resolved FOR THAT
  // CLASS, so one property is `part` on a class whose SHACL says maxCount 1
  // and `parts` on one that does not. That is precisely the derivation a
  // consumer cannot perform from `property.uri`, which is why the field exists.
  //
  // Interfaces are indexed alongside types: an abstract class is browsable as
  // an OntologyClass and its properties are real fields on the emitted
  // interface. Keyed by MappedField.owlUri, not propertyUri, so a synthetic
  // inverse field (owlUri "<uri>#inverse", propertyUri the FORWARD property)
  // cannot answer for the forward property it merely points at.
  const fieldNamesByClass = new Map<string, ReadonlyMap<string, string>>();
  for (const container of [
    ...mapped.types.values(),
    ...mapped.interfaces.values(),
  ]) {
    const byOwlUri = new Map<string, string>();
    for (const field of container.fields.values()) {
      byOwlUri.set(field.owlUri, field.graphqlName);
    }
    fieldNamesByClass.set(container.owlUri, byOwlUri);
  }

  /**
   * The field name a ClassProperty row answers to. Carried when its producer
   * knew it; else the class's own emitted field for that property; else — the
   * property projects NO field on this class (SHACL sh:maxCount 0, an
   * unexposed range under mode "explicit", or a class that was never
   * projected) — the OWL local name.
   *
   * The last rung is deliberately the rawest possible answer. There is no
   * string `field(name:)` would accept here, and the tempting alternatives
   * (the global name map's entry for this property, or a re-run of the naming
   * rules) both hand back a plausible field name that this class does not
   * serve. The local name adds nothing the consumer did not already have in
   * `property.uri`, so it cannot be mistaken for one that works.
   */
  const classPropertyName = (cp: ClassPropertyValue): string =>
    cp.graphqlName ??
    fieldNamesByClass.get(cp.classUri)?.get(cp.propertyUri) ??
    getLocalName(cp.propertyUri);

  /**
   * A typed connection over one TBox type, shaped like every connection:
   * edges with a node and a cursor, and the shared PageInfo.
   */
  const buildListConnection = (
    base: string,
    node: () => GraphQLObjectType,
  ): GraphQLObjectType => {
    const edge = new GraphQLObjectType({
      name: `${base}Edge`,
      description: `One edge of ${base}Connection.`,
      fields: () => ({
        node: { type: new GraphQLNonNull(node()) },
        cursor: { type: new GraphQLNonNull(GraphQLString) },
      }),
    });
    return new GraphQLObjectType({
      name: `${base}Connection`,
      description: `A page of ${base} values, paged by first/after: 50 by default, at most 100.`,
      fields: () => ({
        edges: {
          type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(edge))),
        },
        pageInfo: { type: new GraphQLNonNull(options.pageInfo) },
      }),
    });
  };
  const ontologyClassConnection = buildListConnection(
    "OntologyClass",
    () => ontologyClass,
  );
  const classPropertyConnection = buildListConnection(
    "ClassProperty",
    () => classProperty,
  );
  const ontologyPropertyConnection = buildListConnection(
    "OntologyProperty",
    () => ontologyProperty,
  );

  const propertyKind = new GraphQLEnumType({
    name: "PropertyKind",
    values: {
      DATATYPE: { value: "datatype" },
      OBJECT: { value: "object" },
      ANNOTATION: { value: "annotation" },
    },
  });

  /**
   * What the shapes say about a property on a class: the conjunction over
   * the class and its ancestors — the same resolveShapeSpec the mapper
   * reads, so the browsable TBox reports what the emitted ABox field
   * carries.
   */
  const specOf = (cp: ClassPropertyValue): ShapeSpec => {
    const property = ir.properties.get(cp.propertyUri);
    if (!property) {
      return { singular: false, required: false, omit: false };
    }
    return resolveShapeSpec(
      property,
      cp.classUri,
      ir.classes.get(cp.classUri)?.ancestors ?? [],
    );
  };

  /** Shape texts as the descriptive resolvers read literals. */
  const asLexicals = (texts: readonly RawText[] | undefined) =>
    (texts ?? []).map(([value, lang]) => ({ value, lang }));

  const groupsByUri = new Map(
    ir.extraction.shapeGroups.map((group) => [group.uri, group]),
  );

  const propertyGroup = new GraphQLObjectType<
    { uri: string; labels: readonly RawText[]; order?: number },
    CompilerContext
  >({
    name: "PropertyGroup",
    description:
      "A sh:PropertyGroup: a set of fields a form or a card shows together.",
    fields: () => ({
      uri: {
        type: new GraphQLNonNull(GraphQLID),
        resolve: (g) => g.uri,
      },
      label: {
        type: new GraphQLNonNull(GraphQLString),
        args: LANG_ARGS,
        description:
          "The group's rdfs:label — exact language tag, else untagged — else the IRI local name.",
        resolve: (g, args: LangArgs) =>
          resolveLabel(asLexicals(g.labels), resolveLang(args)) ??
          getLocalName(g.uri),
      },
      order: {
        type: GraphQLFloat,
        description: "The group's sh:order.",
        resolve: (g) => g.order ?? null,
      },
    }),
  });

  const ontologyProperty: GraphQLObjectType = new GraphQLObjectType<
    PropertyNode,
    CompilerContext
  >({
    name: "OntologyProperty",
    fields: () => ({
      uri: {
        type: new GraphQLNonNull(GraphQLID),
        resolve: (p) => p.uri,
      },
      label: { type: GraphQLString, resolve: (p) => p.label },
      definition: { type: GraphQLString, resolve: (p) => p.definition },
      domain: {
        type: ontologyClass,
        resolve: (p) => (p.domains[0] ? ir.classes.get(p.domains[0]) : null),
      },
      range: {
        type: new GraphQLNonNull(GraphQLString),
        resolve: (p) => {
          switch (p.range.kind) {
            case "scalar":
              return p.range.customDatatype ?? p.range.xsd;
            case "class":
              return p.range.uri;
            case "union":
              return p.range.members.join(" | ");
            case "unknown":
              return p.range.raw;
          }
        },
      },
      kind: { type: new GraphQLNonNull(propertyKind), resolve: (p) => p.kind },
      functional: {
        type: new GraphQLNonNull(GraphQLBoolean),
        resolve: (p) => p.functional,
      },
      inverse: {
        type: ontologyProperty,
        resolve: (p) => (p.inverse ? ir.properties.get(p.inverse) : null),
      },
      acceptanceCriteria: {
        type: GraphQLString,
        resolve: (p) => getAnnotationValue(p, "acceptanceCriteria"),
      },
      completionGuidance: {
        type: GraphQLString,
        resolve: (p) => getAnnotationValue(p, "completionGuidance"),
      },
      namespace: {
        type: new GraphQLNonNull(GraphQLString),
        resolve: (p) => p.namespace,
      },
    }),
  });

  const classProperty: GraphQLObjectType = new GraphQLObjectType<
    ClassPropertyValue,
    CompilerContext
  >({
    name: "ClassProperty",
    description:
      "Class-scoped view of a property: SHACL cardinality is a fact about a (class, property) pair — and so is `name`.",
    fields: () => ({
      name: {
        type: new GraphQLNonNull(GraphQLString),
        description:
          "The field name this property answers to ON THIS CLASS — the exact string `EntityMeta.field(name:)` accepts, so `fields { name }` and `field(name:)` round-trip. Class-scoped because per-class cardinality decides pluralization: one property is `part` on one class and `parts` on another. When the property projects no field on this class (SHACL sh:maxCount 0, an unexposed range, an unprojected class) the OWL local name is returned as a label — there is no name `field(name:)` would accept.",
        resolve: (cp) => classPropertyName(cp),
      },
      property: {
        type: new GraphQLNonNull(ontologyProperty),
        resolve: (cp) => ir.properties.get(cp.propertyUri),
      },
      required: {
        type: new GraphQLNonNull(GraphQLBoolean),
        description:
          "Whether validation enforces a value: sh:minCount 1 or more at sh:Violation severity, on an active, unconditional shape of this class or an ancestor.",
        resolve: (cp) => specOf(cp).required,
      },
      singular: {
        type: new GraphQLNonNull(GraphQLBoolean),
        resolve: (cp) => specOf(cp).singular,
      },
      label: {
        type: new GraphQLNonNull(GraphQLString),
        args: LANG_ARGS,
        description:
          "What to call this field: the shape's sh:name — exact language tag, else untagged — else the property's own label.",
        resolve: (cp, args: LangArgs) =>
          resolveLabel(asLexicals(specOf(cp).names), resolveLang(args)) ??
          ir.properties.get(cp.propertyUri)?.label ??
          getLocalName(cp.propertyUri),
      },
      description: {
        type: GraphQLString,
        args: LANG_ARGS,
        description:
          "The shape's sh:description — exact language tag, else untagged — else the property's definition.",
        resolve: (cp, args: LangArgs) =>
          resolveLabel(
            asLexicals(specOf(cp).descriptions),
            resolveLang(args),
          ) ??
          ir.properties.get(cp.propertyUri)?.definition ??
          null,
      },
      order: {
        type: GraphQLFloat,
        description:
          "The shape's sh:order. `_meta.fields` and `OntologyClass.properties` list grouped fields first, by the group's order then IRI, then by this, then by the property's local name.",
        resolve: (cp) => specOf(cp).order ?? null,
      },
      group: {
        type: propertyGroup,
        description: "The shape's sh:group.",
        // Every group a shape names is described with the shapes.
        resolve: (cp) => {
          const uri = specOf(cp).group;
          return uri === undefined ? null : groupsByUri.get(uri);
        },
      },
      defaultValue: {
        type: GraphQLString,
        description:
          "The shape's sh:defaultValue, as its lexical form or IRI. A hint: the field does not serve it.",
        resolve: (cp) => specOf(cp).defaultValue ?? null,
      },
      minCount: {
        type: GraphQLInt,
        description: "The largest sh:minCount the shapes enforce.",
        resolve: (cp) => specOf(cp).minCount ?? null,
      },
      maxCount: {
        type: GraphQLInt,
        description: "The smallest sh:maxCount the shapes enforce.",
        resolve: (cp) => specOf(cp).maxCount ?? null,
      },
      pattern: {
        type: GraphQLString,
        description: "The sh:pattern a value must match.",
        resolve: (cp) => specOf(cp).pattern ?? null,
      },
      minLength: {
        type: GraphQLInt,
        description: "The sh:minLength of a value.",
        resolve: (cp) => specOf(cp).minLength ?? null,
      },
      maxLength: {
        type: GraphQLInt,
        description: "The sh:maxLength of a value.",
        resolve: (cp) => specOf(cp).maxLength ?? null,
      },
      oneOf: {
        type: new GraphQLList(new GraphQLNonNull(GraphQLString)),
        description:
          "The sh:in values a value must be one of, as lexical forms or IRIs.",
        resolve: (cp) => specOf(cp).oneOf ?? null,
      },
      inherited: {
        type: new GraphQLNonNull(GraphQLBoolean),
        resolve: (cp) =>
          !(
            ir.classes
              .get(cp.classUri)
              ?.ownProperties.includes(cp.propertyUri) ?? false
          ),
      },
    }),
  });

  /** A class's properties, in the order `orderClassFields` defines. */
  const listClassProperties = (node: ClassNode): ClassPropertyValue[] =>
    orderClassFields(ir, node).map((propertyUri) => ({
      propertyUri,
      classUri: node.uri,
    }));

  const ontologyClass: GraphQLObjectType = new GraphQLObjectType<
    ClassNode,
    CompilerContext
  >({
    name: "OntologyClass",
    // A real Node: identity (uri: ID!) plus self-description (_meta), like
    // every generated type. The old blocker — EntityMeta resolvers key off
    // EntityValue and a ClassNode is not one — is closed by the
    // classNodeEntityValue adapter above; `_meta.type` answers the
    // meta-class owl:Class. OntologyProperty deliberately does NOT get the
    // same treatment (kept as scope, not principle): it keeps uri: ID! and
    // stays a non-Node.
    interfaces: () => [nodeInterface],
    fields: () => ({
      uri: { type: new GraphQLNonNull(GraphQLID), resolve: (c) => c.uri },
      _meta: {
        type: new GraphQLNonNull(entityMeta),
        description: "Self-describing TBox access for this class.",
        resolve: async (c, _args, ctx) =>
          classNodeEntityValue(c, await loadClassLabels(c, ctx)),
      },
      label: {
        type: GraphQLString,
        description:
          "The class's rdfs:label in English, else untagged, else any language; else its local name.",
        resolve: async (c, _args, ctx) =>
          resolveTitle(
            await loadClassLabels(c, ctx),
            DEFAULT_LANG,
            c.uri,
            "OntologyClass",
          ),
      },
      definition: { type: GraphQLString, resolve: (c) => c.definition },
      superclass: {
        type: ontologyClass,
        resolve: (c) =>
          c.superclasses[0] ? ir.classes.get(c.superclasses[0]) : null,
      },
      superclasses: {
        type: new GraphQLNonNull(ontologyClassConnection),
        args: LIST_ARGS,
        description:
          "Every class this class descends from, nearest first: by the fewest subclass steps, and at one distance by IRI in code-point order. Each once; never the class itself.",
        resolve: (c, args: ListArgs) =>
          connectionOfList(orderSuperclasses(ir, c), (n) => n.uri, args),
      },
      subclasses: {
        type: new GraphQLNonNull(ontologyClassConnection),
        args: LIST_ARGS,
        description:
          "The classes that name this one as a direct superclass, by IRI in code-point order.",
        resolve: (c, args: ListArgs) =>
          connectionOfList(
            c.subclasses
              .map((uri) => ir.classes.get(uri))
              .filter((n): n is ClassNode => n !== undefined)
              .sort(byUri),
            (n) => n.uri,
            args,
          ),
      },
      properties: {
        type: new GraphQLNonNull(classPropertyConnection),
        args: LIST_ARGS,
        description:
          "The class's properties, in the order of `_meta.fields` on its instances.",
        resolve: (c, args: ListArgs) =>
          connectionOfList(
            listClassProperties(c),
            (cp) => cp.propertyUri,
            args,
          ),
      },
      instances: {
        type: new GraphQLNonNull(nodeConnection()),
        args: CONNECTION_ARGS,
        description:
          "Named instances of this class (blank-node instances are embeddable and not standalone-resolvable).",
        resolve: async (c, args, ctx) => {
          // META BRANCH: the meta-class's instances are the classes
          // themselves, straight from the frozen IR — no store round-trip.
          // Each edge node is a ClassNode, which Node.resolveType's
          // identity branch sends to OntologyClass. toConnection sorts by
          // URI, so cursors are stable across requests.
          if (c === OWL_CLASS_NODE) {
            return toConnection([...ir.classes.values()], args);
          }
          // Unprojected class (mode "explicit" outside the allowlist): the
          // population is empty by definition — see isProjected.
          if (!isProjected(c.uri)) {
            return emptyConnection();
          }
          // The loader's list is already in absolute-IRI currency — the same
          // currency the cursors encode and EntityValue.uri carries.
          const uris = await ctx.listLoader.load(c.uri);
          const page = paginateUriWindow(uris, args);
          const entities = await ctx.entityLoader.loadMany(page.window);
          return connectionFromPage(unwrapEntities(entities), page);
        },
      },
      instanceCount: {
        type: new GraphQLNonNull(GraphQLInt),
        description: "Count of NAMED instances (matches `instances`).",
        // The meta-class counts ir.classes — the exact set its `instances`
        // connection yields — NOT instanceStats(owl:Class), which counts
        // every `a owl:Class` subject in the store, including declarations
        // the compiler filtered (standard-vocabulary classes). The two must
        // never drift: `instances` and `instanceCount` are one promise —
        // which is also why an unprojected class answers 0 (its `instances`
        // connection is empty by definition; see isProjected).
        resolve: (c) =>
          c === OWL_CLASS_NODE
            ? ir.classes.size
            : isProjected(c.uri)
              ? (ir.extraction.instanceStats.get(c.uri)?.named ?? 0)
              : 0,
      },
      isAbstract: {
        type: new GraphQLNonNull(GraphQLBoolean),
        resolve: (c) => c.isAbstract,
      },
      namespace: {
        type: new GraphQLNonNull(GraphQLString),
        resolve: (c) => c.namespace,
      },
    }),
  });

  const ontology = new GraphQLObjectType<NamespaceInfo, CompilerContext>({
    name: "Ontology",
    fields: () => ({
      prefix: {
        type: new GraphQLNonNull(GraphQLString),
        resolve: (n) => n.prefix,
      },
      namespace: {
        type: new GraphQLNonNull(GraphQLString),
        resolve: (n) => n.uri,
      },
      label: { type: GraphQLString, resolve: (n) => n.prefix },
      classes: {
        type: new GraphQLNonNull(ontologyClassConnection),
        args: LIST_ARGS,
        description:
          "The classes in this namespace, by IRI in code-point order.",
        resolve: (n, args: ListArgs) =>
          connectionOfList(
            [...ir.classes.values()]
              .filter((c) => c.namespace === n.prefix)
              .sort(byUri),
            (c) => c.uri,
            args,
          ),
      },
      properties: {
        type: new GraphQLNonNull(ontologyPropertyConnection),
        args: LIST_ARGS,
        description:
          "The properties in this namespace, by IRI in code-point order.",
        resolve: (n, args: ListArgs) =>
          connectionOfList(
            [...ir.properties.values()]
              .filter((p) => p.namespace === n.prefix)
              .sort(byUri),
            (p) => p.uri,
            args,
          ),
      },
    }),
  });

  const { slots, readers } = buildSlotsSchema(
    mapped,
    nodeInterface,
    loadClassLabels,
  );
  const validation = options.report
    ? buildValidationSchema(mapped, {
        nodeInterface,
        classProperty,
        pageInfo: options.pageInfo,
        explicit: options.explicit,
        isProjected,
      })
    : undefined;

  const entityMeta = new GraphQLObjectType<EntityValue, CompilerContext>({
    name: "EntityMeta",
    description:
      "Self-describing TBox access attached to every generated type, plus the generic descriptive fields a lens renders without knowing the concrete type.",
    fields: () => ({
      curie: {
        type: new GraphQLNonNull(GraphQLString),
        description:
          "Compact display form of `uri`: `prefix:local` from the compiled namespace inventory, else the absolute IRI unchanged, else the GraphQL type name when the value has no IRI at all (an embedded blank node). TOTAL, exactly like `title`. NEVER an identity — `uri` is the only address; this string is not accepted by `node(id:)` and never appears in a cursor.",
        // The one internal caller of toPrefixed, and the use its header names
        // as legitimate: a String a consumer renders, that nothing reads back.
        // The inventory is the compiled one (mapped.namespaces, the same map
        // the context carries), read from the closure like every other
        // structural fact in this file — no store, no request state.
        resolve: (parent) =>
          parent.uri === null
            ? parent.typename
            : toPrefixed(parent.uri, mapped.namespaces),
      },
      title: {
        type: new GraphQLNonNull(GraphQLString),
        args: LANG_ARGS,
        description:
          "TOTAL display string: label(lang), else any-tag literal, else the IRI local name, else the IRI, else the GraphQL type name when the value has no IRI at all (an embedded blank node). Never null — render this.",
        resolve: (parent, args: LangArgs) =>
          resolveTitle(
            selectLexicals(parent.triples, getChainsFor(parent.typename).title),
            resolveLang(args),
            parent.uri,
            parent.typename,
          ),
      },
      label: {
        type: GraphQLString,
        args: LANG_ARGS,
        description:
          "rdfs:label, else skos:prefLabel, else the class's own name/title predicate — exact language tag, else untagged. Null when none is asserted; `title` is the total alternative.",
        resolve: (parent, args: LangArgs) =>
          resolveLabel(
            selectLexicals(parent.triples, getChainsFor(parent.typename).label),
            resolveLang(args),
          ),
      },
      comment: {
        type: GraphQLString,
        args: LANG_ARGS,
        description:
          "Incidental prose: rdfs:comment, else the class's own summary predicate. Null when none is asserted.",
        resolve: (parent, args: LangArgs) =>
          resolveLabel(
            selectLexicals(
              parent.triples,
              getChainsFor(parent.typename).comment,
            ),
            resolveLang(args),
          ),
      },
      definition: {
        type: GraphQLString,
        args: LANG_ARGS,
        description:
          "Defining prose: skos:definition, else the class's own description predicate. Null when none is asserted.",
        resolve: (parent, args: LangArgs) =>
          resolveLabel(
            selectLexicals(
              parent.triples,
              getChainsFor(parent.typename).definition,
            ),
            resolveLang(args),
          ),
      },
      type: {
        type: new GraphQLNonNull(ontologyClass),
        resolve: (parent) => {
          // TBox branch: an OntologyClass parent's class is the meta-class.
          // Identity-based — only the adapter mints members of the set.
          if (tboxMetaParents.has(parent)) {
            return OWL_CLASS_NODE;
          }
          const classUri = mapped.nameMap.toOWL(parent.typename);
          return classUri ? ir.classes.get(classUri) : null;
        },
      },
      field: {
        type: classProperty,
        args: { name: { type: new GraphQLNonNull(GraphQLString) } },
        resolve: (parent, args: { name: string }) => {
          const classUri = mapped.nameMap.toOWL(parent.typename);
          const mappedType = mapped.types.get(parent.typename);
          const field = mappedType?.fields.get(args.name);
          if (!classUri || !field || !ir.properties.has(field.propertyUri)) {
            return null;
          }
          // graphqlName comes from the FIELD, not from args.name — they are
          // the same string (Pass 4 keys the map by graphqlName), and taking
          // it from the field keeps the answer sourced from the schema rather
          // than echoed back from the caller.
          return {
            propertyUri: field.propertyUri,
            classUri,
            graphqlName: field.graphqlName,
          };
        },
      },
      fields: {
        type: new GraphQLNonNull(
          new GraphQLList(new GraphQLNonNull(classProperty)),
        ),
        resolve: (parent) => {
          const classUri = mapped.nameMap.toOWL(parent.typename);
          const node = classUri ? ir.classes.get(classUri) : undefined;
          return node ? listClassProperties(node) : [];
        },
      },
      slots: {
        type: new GraphQLNonNull(slots),
        description:
          "The same eight questions answered for every node: label, category, description, facts, location, parent, status, version.",
        resolve: (parent) => parent,
      },
      ...(validation ? { violations: validation.violationsField } : {}),
    }),
  });

  const queryFields: GraphQLFieldConfigMap<unknown, CompilerContext> = {
    ...(validation ? { validation: validation.queryField } : {}),
    ontologies: {
      type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(ontology))),
      resolve: () => [...mapped.namespaces.values()],
    },
    ontology: {
      type: ontology,
      args: { prefix: { type: new GraphQLNonNull(GraphQLString) } },
      resolve: (_parent, args: { prefix: string }) =>
        mapped.namespaces.get(args.prefix) ?? null,
    },
    ontologyClass: {
      type: ontologyClass,
      args: { uri: { type: new GraphQLNonNull(GraphQLString) } },
      // The meta-class round-trips through the same two spellings every IR
      // class does — the absolute IRI and the `${namespace}:${localName}`
      // convenience form — checked after the IR map so the IR always wins.
      resolve: (_parent, args: { uri: string }) =>
        ir.classes.get(args.uri) ??
        (args.uri === OWL_CLASS_NODE.uri || args.uri === OWL_CLASS_PREFIXED
          ? OWL_CLASS_NODE
          : null) ??
        [...ir.classes.values()].find(
          (c) => `${c.namespace}:${c.uri.split(/[#/]/).pop()}` === args.uri,
        ) ??
        null,
    },
    ontologyProperty: {
      type: ontologyProperty,
      args: { uri: { type: new GraphQLNonNull(GraphQLString) } },
      resolve: (_parent, args: { uri: string }) =>
        ir.properties.get(args.uri) ??
        [...ir.properties.values()].find(
          (p) => `${p.namespace}:${p.uri.split(/[#/]/).pop()}` === args.uri,
        ) ??
        null,
    },
    search: buildSearchField(mapped, readers, nodeConnection),
  };

  return {
    ontology,
    ontologyClass,
    classProperty,
    ontologyProperty,
    entityMeta,
    queryFields,
    isClassNode,
  };
}
