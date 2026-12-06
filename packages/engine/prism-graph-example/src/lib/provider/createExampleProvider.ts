/**
 * The provider itself: a schema built from the authored contract, and a tree
 * of plain objects to execute it against.
 *
 * THERE IS NO RESOLVER MAP IN THIS FILE, OR ANYWHERE IN THIS PACKAGE. Two
 * graphql-js behaviours make one unnecessary:
 *
 *   - `defaultFieldResolver` invokes a function-valued property as
 *     `source[field](args, context, info)`, so an argument-taking field is
 *     just a method on the view object.
 *   - `defaultTypeResolver` reads a string `__typename` off the value, so
 *     Node polymorphism needs no `resolveType`.
 *
 * Derived and relational fields are therefore zero-argument arrow functions,
 * and scalars are plain values. Using functions uniformly for derived fields
 * also sidesteps every construction-order cycle in the graph (a station's
 * `_meta.type` is a class, whose `instances` are stations) without lazy
 * getters, which only complicate coverage.
 */

import { buildSchema, isObjectType } from "graphql";
import compareCodePoints from "./compareCodePoints.js";
import {
  type ConnectionArgs,
  type ConnectionPage,
  sliceConnection,
  sliceList,
  toCursor,
} from "./connection.js";
import {
  DEFAULT_FACT_COUNT,
  DEFAULT_LANG,
  GEO_POINT_CLASS_URI,
  IN_ZONE,
  LATITUDE,
  LOCATION,
  LONGITUDE,
  MAX_MENTION_LINKS,
  META_CLASS_URI,
  PART_OF_NETWORK,
  PLATFORM_COUNT,
  SERVES_LINE,
  SERVICE_STATUS,
  TIMETABLE,
  TRANSFER_MINUTES,
} from "./constants.js";
import { exampleDataset } from "./dataset.js";
import decodeTarget from "./decodeTarget.js";
import {
  localName,
  resolveLabel,
  resolveText,
  resolveTitle,
} from "./descriptive.js";
import { readProviderSdl } from "./providerSdl.js";
import readLinkTargets from "./readLinkTargets.js";
import {
  type Described,
  isRef,
  selectChains,
  selectFactProperties,
  selectShown,
  selectSpeaking,
} from "./rules.js";
import type {
  ExampleClass,
  ExampleClassProperty,
  ExampleDataset,
  ExampleEntity,
  ExampleGeoPoint,
  ExampleOntology,
  ExampleProperty,
  ExampleProvider,
  ExampleRef,
  LangMap,
} from "./types.js";

/**
 * The language tags a search accepts: the shape of a BCP 47 tag (a primary
 * subtag of letters, then subtags of letters and digits, each of one to eight
 * characters, joined by `-`), at most 35 characters long.
 */
const LANGUAGE_TAG = /^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;
const MAX_LANGUAGE_TAG = 35;

/**
 * A view object: scalars, nested views, and zero-argument thunks. The schema
 * is the type system here — graphql-js checks every field against the SDL at
 * execution time, so restating the SDL in TypeScript would buy nothing.
 */
type View = Record<string, unknown>;

/** Arguments of the language-tagged `EntityMeta` fields. */
interface LangArgs {
  readonly lang: string;
}

/** Arguments of a TBox list. */
type ListArgs = Pick<ConnectionArgs, "first" | "after">;

/** Arguments of `Query.search`. */
interface SearchArgs extends ListArgs {
  readonly text: string;
  readonly lang: string | null;
}

/** Arguments of `EntitySlots.facts`. */
interface FactArgs {
  readonly first: number | null;
}

/** Everything `_meta` needs. `uri` is null for an embeddable. */
interface MetaSource extends Described {
  readonly uri: string | null;
  readonly typename: string;
  readonly cls: ExampleClass;
}

/** An entity paired with its resolved class and its built view. */
interface EntityRecord {
  readonly entity: ExampleEntity;
  readonly view: View;
}

/** A page as a connection view: edges with cursors, and the page flags. */
const buildPageView = <T>(
  page: ConnectionPage<T>,
  identify: (item: T) => string,
  view: (item: T) => unknown,
): View => {
  const edges = page.items.map((item) => ({
    node: view(item),
    cursor: toCursor(identify(item)),
  }));
  return {
    edges,
    pageInfo: {
      hasNextPage: page.hasNextPage,
      hasPreviousPage: page.hasPreviousPage,
      startCursor: edges.at(0)?.cursor ?? null,
      endCursor: edges.at(-1)?.cursor ?? null,
    },
  };
};

/** An ordered list paged by `first`/`after`, as a connection view. */
const buildListView = <T>(
  items: readonly T[],
  identify: (item: T) => string,
  view: (item: T) => unknown,
  args: ListArgs,
): View => buildPageView(sliceList(items, identify, args), identify, view);

/** The namespace part of an IRI — everything before the local name. */
const namespaceOf = (uri: string): string =>
  uri.slice(0, uri.length - localName(uri).length);

/**
 * Build an executable provider over `dataset`. The dataset is a parameter, not
 * a hard-wired import, so the defensive paths below (a dangling property
 * reference, a class cycle, an entity of an unknown class) are reachable from
 * tests with a purpose-built dataset rather than being untestable dead code.
 *
 * @note Impure: reads the provider SDL from the filesystem on every call.
 */
export const createExampleProvider = (
  dataset: ExampleDataset = exampleDataset,
): ExampleProvider => {
  const sdl = readProviderSdl();
  const schema = buildSchema(sdl);

  /**
   * The field names each object type in this provider's schema declares.
   *
   * Read off the BUILT SCHEMA rather than a hand-kept list, so adding a field
   * to `schema/extension.graphql` is all it takes for that field to become
   * addressable through `_meta.field(name:)`.
   */
  const fieldNamesByType = new Map(
    Object.values(schema.getTypeMap())
      .filter(isObjectType)
      .map((type): [string, ReadonlySet<string>] => [
        type.name,
        new Set(Object.keys(type.getFields())),
      ]),
  );

  /**
   * Does this entity's GraphQL type actually declare a field called `name`?
   *
   * The contract makes `ClassProperty.name` "the field name this property
   * answers to ON THIS CLASS — the exact string `EntityMeta.field(name:)`
   * accepts", and says what to do when a property projects no field at all:
   * return the OWL local name as a LABEL, and accept no such name at
   * `field(name:)`. This dataset has such a case — `metro:note` is declared
   * on the abstract `Stop` and inherited by every station, and no concrete
   * type in the extension SDL exposes a `note` field — so without this the
   * provider fabricated a plausible-but-wrong field name and then honoured it,
   * which is the outcome the contract's fallback clause exists to forbid.
   *
   * PRECONDITION: every `typename` reaching here is an object type this
   * schema declares. The entity typenames are a literal union the extension
   * SDL declares, and the two synthetic ones (`OntologyClass`, `GeoPoint`)
   * are written a few lines below. There is deliberately no "unknown type"
   * arm: an arm no test can reach is dead code rather than defence.
   */
  const projectsField = (typename: string, name: string): boolean =>
    (fieldNamesByType.get(typename) as ReadonlySet<string>).has(name);

  const classByUri = new Map(dataset.classes.map((cls) => [cls.uri, cls]));
  const propertyByUri = new Map(dataset.properties.map((p) => [p.uri, p]));

  // -------------------------------------------------------------------
  // TBox traversal
  // -------------------------------------------------------------------

  /**
   * The compact (curie) form of an IRI: the declared prefix of the longest
   * namespace the IRI starts with, plus the remainder.
   *
   * Longest-match, not first-match, so a namespace that is a prefix of another
   * cannot shadow it. Falls back to the whole IRI when nothing is declared,
   * which keeps the field total.
   *
   * Note this resolves against `dataset.ontologies` — the same prefix/namespace
   * pairs `Query.ontologies` publishes — so a client can derive exactly the
   * same string itself. The compact form is a convenience, never a secret.
   */
  const curieOf = (uri: string): string => {
    const match = dataset.ontologies
      .filter((ontology) => uri.startsWith(ontology.namespace))
      .sort((a, b) => b.namespace.length - a.namespace.length)[0];
    return match === undefined
      ? uri
      : `${match.prefix}:${uri.slice(match.namespace.length)}`;
  };

  /**
   * The transitive superclasses, nearest first: by distance, and at one
   * distance by IRI, so the first that states a rule is the nearest with the
   * lesser IRI winning a tie. `seen` breaks cycles; an undeclared superclass
   * is skipped.
   */
  const ancestorsOf = (cls: ExampleClass): ExampleClass[] => {
    const seen = new Set([cls.uri]);
    const ancestors: ExampleClass[] = [];
    let level = [cls];
    while (level.length > 0) {
      const next: ExampleClass[] = [];
      for (const member of level) {
        for (const uri of member.superclasses ?? []) {
          const parent = classByUri.get(uri);
          if (parent !== undefined && !seen.has(uri)) {
            seen.add(uri);
            next.push(parent);
          }
        }
      }
      // Code-point order, as every other IRI order the contract states.
      const sorted = next
        .map((parent) => parent.uri)
        .sort(compareCodePoints)
        .map((uri) => classByUri.get(uri) as ExampleClass);
      ancestors.push(...sorted);
      level = sorted;
    }
    return ancestors;
  };

  /**
   * The class's own cardinality declarations followed by every ancestor's,
   * marked `inherited`. Paired with the property IRI so `_meta.field(name:)`
   * has something to match on — see the note on that field below.
   */
  const fieldsOf = (cls: ExampleClass): { uri: string; view: View }[] =>
    [
      ...cls.properties.map((cp) => ({ cp, inherited: false })),
      ...ancestorsOf(cls).flatMap((ancestor) =>
        ancestor.properties.map((cp) => ({ cp, inherited: true })),
      ),
    ].flatMap(({ cp, inherited }) => {
      const property = propertyByUri.get(cp.property);
      return property === undefined
        ? []
        : [
            {
              uri: property.uri,
              view: classPropertyView(cp, property, inherited),
            },
          ];
    });

  // -------------------------------------------------------------------
  // Views
  // -------------------------------------------------------------------

  const nullableClassView = (uri: string | undefined): View | null => {
    const cls = uri === undefined ? undefined : classByUri.get(uri);
    return cls === undefined ? null : classView(cls);
  };

  function propertyView(property: ExampleProperty): View {
    return {
      uri: property.uri,
      label: resolveLabel(property.labels, DEFAULT_LANG),
      definition: resolveLabel(property.definitions, DEFAULT_LANG),
      domain: () => nullableClassView(property.domain),
      range: property.range,
      kind: property.kind,
      functional: property.functional,
      inverse: () => {
        const inverse =
          property.inverse === undefined
            ? undefined
            : propertyByUri.get(property.inverse);
        return inverse === undefined ? null : propertyView(inverse);
      },
      namespace: namespaceOf(property.uri),
    };
  }

  function classPropertyView(
    cp: ExampleClassProperty,
    property: ExampleProperty,
    inherited: boolean,
  ): View {
    return {
      // The key `_meta.field(name:)` accepts — WHEN this property projects a
      // field at all. The contract requires the field but cannot say what a
      // hand-written provider should put in it: for the compiler `name` means
      // "the GraphQL field name I derived", and this provider derives nothing.
      // So it states its own rule — the property IRI's local name — and serves
      // it here so the argument round-trips: read `name` off `_meta.fields`,
      // pass it straight back to `field()`.
      //
      // For a property the schema does not expose the same string is the
      // contract's LABEL fallback instead, and `field()` above declines it.
      // The two readings are deliberately the same characters: the contract
      // asks that the fallback tell a consumer nothing `property.uri` did not
      // already, not that it be visibly different.
      name: localName(property.uri),
      property: () => propertyView(property),
      required: cp.required,
      singular: cp.singular,
      inherited,
    };
  }

  /**
   * A fact: the name its property answers to, its value — its literal for
   * the language asked for, else the IRI it holds — and the node it names.
   */
  const factView = (
    name: string,
    value: LangMap | string,
    node: View | null,
  ): View => ({
    name,
    value: (args: LangArgs) =>
      typeof value === "string"
        ? value
        : (resolveText(value, args.lang) as string),
    node,
  });

  /**
   * The fact one pointer slot answers with: the first predicate in the chain
   * with a literal answers with its least one; otherwise its references are
   * tried in code-point order, never the node itself, and the first that
   * names a node answers. A
   * reference that names nothing is skipped, so the slot never points at
   * nothing.
   */
  const pointerOf = (
    source: MetaSource,
    chain: readonly string[],
  ): View | null => {
    for (const predicate of chain) {
      const { literals, refs } = selectShown(source, predicate);
      if (literals !== undefined) {
        return factView(localName(predicate), literals, null);
      }
      for (const iri of refs.filter((ref) => ref !== source.uri)) {
        const node = viewByUri.get(iri) ?? nullableClassView(iri);
        if (node !== null) {
          return factView(localName(predicate), iri, node);
        }
      }
    }
    return null;
  };

  /** The class and its ancestors, nearest first: what rules are read from. */
  const lineageOf = (cls: ExampleClass): ExampleClass[] => [
    cls,
    ...ancestorsOf(cls),
  ];

  /** `_meta.title`: the label slot reads the same chain. */
  const titleOf = (source: MetaSource, lang: string): string =>
    resolveTitle(
      selectSpeaking(source, selectChains(lineageOf(source.cls)).title)
        ?.literals,
      lang,
      source.uri,
      source.typename,
    );

  /** The `description` slot's text: the description chain's best literal. */
  const readDescription = (source: MetaSource, lang: string): string | null =>
    resolveText(
      selectSpeaking(source, selectChains(lineageOf(source.cls)).description)
        ?.literals,
      lang,
    );

  /** The node `node(id:)` resolves an IRI to, or null. */
  const resolveNode = (iri: string): View | null =>
    viewByUri.get(iri) ?? nullableClassView(iri);

  /**
   * The things a text links to: each of its first links' targets read as
   * written, then with its escapes read, each as an IRI and then as a compact
   * name; the first reading that names a node wins. Once each, in the order
   * of the first link.
   */
  const readMentions = (text: string): View[] => {
    const mentioned = new Map<string, View>();
    for (const target of readLinkTargets(text, MAX_MENTION_LINKS)) {
      const decoded = decodeTarget(target);
      const iri = [target, decoded, expandUri(target), expandUri(decoded)].find(
        (candidate) => resolveNode(candidate) !== null,
      );
      if (iri !== undefined && !mentioned.has(iri)) {
        mentioned.set(iri, resolveNode(iri) as View);
      }
    }
    return [...mentioned.values()];
  };

  function slotsView(source: MetaSource): View {
    const lineage = lineageOf(source.cls);
    const chains = selectChains(lineage);
    const pointer = (chain: readonly string[]) => pointerOf(source, chain);
    return {
      label: (args: LangArgs) => titleOf(source, args.lang),
      category: (args: LangArgs) =>
        resolveTitle(
          source.cls.labels,
          args.lang,
          source.cls.uri,
          "OntologyClass",
        ),
      description: (args: LangArgs) => {
        const text = readDescription(source, args.lang);
        return text === null
          ? null
          : { text, mentions: () => readMentions(text) };
      },
      facts: (args: FactArgs) => {
        const used = new Set([
          selectSpeaking(source, chains.title)?.predicate,
          selectSpeaking(source, chains.description)?.predicate,
        ]);
        return selectFactProperties(lineage, propertyByUri)
          .filter((property) => !used.has(property.uri))
          .flatMap((property) => {
            const { literals } = selectShown(source, property.uri);
            return literals === undefined
              ? []
              : [factView(localName(property.uri), literals, null)];
          })
          .slice(0, Math.max(0, args.first ?? DEFAULT_FACT_COUNT));
      },
      location: () => pointer(chains.location),
      parent: () => pointer(chains.parent),
      status: () => pointer(chains.status),
      version: () => pointer(chains.version),
    };
  }

  function metaView(source: MetaSource): View {
    const chains = selectChains(lineageOf(source.cls));
    const literals = (chain: readonly string[]) =>
      selectSpeaking(source, chain)?.literals;
    return {
      title: (args: LangArgs) => titleOf(source, args.lang),
      label: (args: LangArgs) =>
        resolveLabel(literals(chains.label), args.lang),
      comment: (args: LangArgs) =>
        resolveLabel(literals(chains.comment), args.lang),
      definition: (args: LangArgs) =>
        resolveLabel(literals(chains.definition), args.lang),
      slots: () => slotsView(source),
      // The compact display form of this entity's IRI, and the contract fixes
      // what an embeddable answers: "for a value with no IRI at all (an
      // embedded blank node) — the GraphQL type name". Compacting the CLASS
      // IRI instead reads better in isolation ("this is a geo:GeoPoint") and
      // is the wrong answer: a provider whose job is to demonstrate the
      // contract cannot quietly serve a nicer one. The typename tier is the
      // same tail `title` falls back to, so the two agree.
      curie: () =>
        source.uri === null ? source.typename : curieOf(source.uri),
      type: () => classView(source.cls),
      fields: () => fieldsOf(source.cls).map((field) => field.view),
      // Matches `ClassProperty.name` — but only where that name is a REAL
      // field on this entity's GraphQL type. `fields` publishes an entry for
      // every property the class declares, including ones this provider's
      // schema does not expose (`note`, inherited from `Stop`); for those the
      // published `name` is a label rather than an address, and the contract
      // says plainly that no such name is one `field(name:)` would accept. So
      // the round-trip holds for every PROJECTED field, and an unprojected one
      // answers null rather than handing back metadata for a field a consumer
      // could never select.
      field: (args: { name: string }) =>
        !projectsField(source.typename, args.name)
          ? null
          : (fieldsOf(source.cls).find(
              (field) => localName(field.uri) === args.name,
            )?.view ?? null),
    };
  }

  function classView(cls: ExampleClass): View {
    return {
      __typename: "OntologyClass",
      uri: cls.uri,
      _meta: () =>
        metaView({
          // An empty or blank class label is no label, as for `category`.
          labels: Object.fromEntries(
            Object.entries(cls.labels ?? {}).filter(
              ([, value]) => value.trim() !== "",
            ),
          ),
          comments: cls.comments,
          definitions: cls.definitions,
          uri: cls.uri,
          typename: "OntologyClass",
          // A class is an instance of the metaclass when the dataset declares
          // one, and of itself otherwise: `type` is non-null, so there is no
          // third answer.
          cls: classByUri.get(META_CLASS_URI) ?? cls,
        }),
      label: resolveLabel(cls.labels, DEFAULT_LANG),
      definition: resolveLabel(cls.definitions, DEFAULT_LANG),
      superclass: () => nullableClassView(cls.superclasses?.[0]),
      superclasses: (args: ListArgs) =>
        buildListView(ancestorsOf(cls), (other) => other.uri, classView, args),
      subclasses: (args: ListArgs) =>
        buildListView(
          dataset.classes
            .filter((other) => other.superclasses?.includes(cls.uri))
            .sort((a, b) => compareCodePoints(a.uri, b.uri)),
          (other) => other.uri,
          classView,
          args,
        ),
      properties: (args: ListArgs) =>
        buildListView(
          fieldsOf(cls),
          (field) => field.uri,
          (field) => field.view,
          args,
        ),
      instances: (args: ConnectionArgs) =>
        connectionView(instancesOf(cls), args),
      instanceCount: () => instancesOf(cls).length,
      isAbstract: cls.isAbstract,
      namespace: namespaceOf(cls.uri),
    };
  }

  const geoPointClass = classByUri.get(GEO_POINT_CLASS_URI);

  const geoPointView = (point: ExampleGeoPoint | undefined): View | null =>
    point === undefined || geoPointClass === undefined
      ? null
      : {
          _meta: () =>
            metaView({
              uri: null,
              typename: "GeoPoint",
              cls: geoPointClass,
              values: {
                [LATITUDE]: [point.latitude],
                [LONGITUDE]: [point.longitude],
              },
            }),
          latitude: point.latitude,
          longitude: point.longitude,
        };

  /** The first value an entity holds for a property. */
  const firstValue = (entity: ExampleEntity, property: string) =>
    entity.values?.[property]?.[0];

  /** The entity a single-valued reference names, or null. */
  const refView = (entity: ExampleEntity, property: string): View | null => {
    const value = firstValue(entity, property) as ExampleRef | undefined;
    return value === undefined ? null : (viewByUri.get(value.ref) ?? null);
  };

  /** The IRIs a multi-valued reference names. */
  const refsOf = (entity: ExampleEntity, property: string): string[] =>
    (entity.values?.[property] ?? []).filter(isRef).map((value) => value.ref);

  const entityView = (entity: ExampleEntity, cls: ExampleClass): View => ({
    __typename: entity.typename,
    uri: entity.uri,
    _meta: () =>
      metaView({ ...entity, uri: entity.uri, typename: entity.typename, cls }),
    name: resolveLabel(entity.labels, DEFAULT_LANG),
    platformCount: firstValue(entity, PLATFORM_COUNT) ?? null,
    transferMinutes: firstValue(entity, TRANSFER_MINUTES) ?? null,
    serviceStatus: firstValue(entity, SERVICE_STATUS) ?? null,
    timetable: firstValue(entity, TIMETABLE) ?? null,
    location: () =>
      geoPointView(firstValue(entity, LOCATION) as ExampleGeoPoint | undefined),
    inZone: () => refView(entity, IN_ZONE),
    network: () => refView(entity, PART_OF_NETWORK),
    servesLine: () =>
      refsOf(entity, SERVES_LINE).flatMap((uri) => {
        const line = viewByUri.get(uri);
        return line === undefined ? [] : [line];
      }),
    // The inverse of `servesLine`, over every entity that carries it — which
    // is `Station` AND `Interchange`. The SDL says `[Stop!]!` for exactly that
    // reason: this list is genuinely mixed, and typing it `[Station!]!` served
    // an `Interchange` under the wrong type name. `defaultResolveTypeFn` picks
    // the concrete type off each view's own `__typename`.
    servedBy: () =>
      records
        .filter((record) =>
          refsOf(record.entity, SERVES_LINE).includes(entity.uri),
        )
        .map((record) => record.view),
  });

  const ontologyView = (ontology: ExampleOntology): View => ({
    prefix: ontology.prefix,
    namespace: ontology.namespace,
    label: ontology.label ?? null,
    classes: (args: ListArgs) =>
      buildListView(
        dataset.classes
          .filter((cls) => cls.uri.startsWith(ontology.namespace))
          .sort((a, b) => compareCodePoints(a.uri, b.uri)),
        (cls) => cls.uri,
        classView,
        args,
      ),
    properties: (args: ListArgs) =>
      buildListView(
        dataset.properties
          .filter((property) => property.uri.startsWith(ontology.namespace))
          .sort((a, b) => compareCodePoints(a.uri, b.uri)),
        (property) => property.uri,
        propertyView,
        args,
      ),
  });

  // -------------------------------------------------------------------
  // ABox index. Entities of an unknown class are dropped: `_meta.type` is
  // non-null, so an entity whose class the TBox does not declare has no
  // conformant representation and must not be served at all.
  // -------------------------------------------------------------------

  const records: EntityRecord[] = [...dataset.entities]
    .sort((a, b) => a.uri.localeCompare(b.uri))
    .flatMap((entity) => {
      const cls = classByUri.get(entity.type);
      return cls === undefined
        ? []
        : [{ entity, view: entityView(entity, cls) }];
    });

  const viewByUri = new Map(
    records.map((record) => [record.entity.uri, record.view]),
  );

  /** Instances of a class, including instances of its subclasses. */
  const instancesOf = (cls: ExampleClass): EntityRecord[] =>
    records.filter((record) => {
      const recordClass = classByUri.get(record.entity.type);
      return (
        recordClass !== undefined &&
        (recordClass.uri === cls.uri ||
          ancestorsOf(recordClass).some((ancestor) => ancestor.uri === cls.uri))
      );
    });

  const connectionView = (
    items: readonly EntityRecord[],
    args: ConnectionArgs,
  ): View =>
    buildPageView(
      sliceConnection(items, (record) => record.entity.uri, args),
      (record) => record.entity.uri,
      (record) => record.view,
    );

  /**
   * The things whose label or description, in `lang`, contains the text,
   * both lower-cased: an equal label, then a label that starts with it, a
   * label that contains it, a description that contains it; within each by
   * the lower-cased label, then by IRI. The text is trimmed, and an empty one
   * finds nothing. Classes are not searched.
   */
  const searchRecords = (args: SearchArgs): EntityRecord[] => {
    const lang = args.lang ?? DEFAULT_LANG;
    if (lang.length > MAX_LANGUAGE_TAG || !LANGUAGE_TAG.test(lang)) {
      throw new Error(
        `Argument "lang" must be a language tag of at most ${MAX_LANGUAGE_TAG} characters`,
      );
    }
    const needle = args.text.trim().toLowerCase();
    if (needle === "") {
      return [];
    }
    return records
      .flatMap((record) => {
        const cls = classByUri.get(record.entity.type) as ExampleClass;
        const source: MetaSource = {
          ...record.entity,
          uri: record.entity.uri,
          typename: record.entity.typename,
          cls,
        };
        const label = titleOf(source, lang).toLowerCase();
        const description = readDescription(source, lang)?.toLowerCase();
        const tier =
          label === needle
            ? 0
            : label.startsWith(needle)
              ? 1
              : label.includes(needle)
                ? 2
                : description?.includes(needle)
                  ? 3
                  : undefined;
        return tier === undefined ? [] : [{ record, tier, label }];
      })
      .sort(
        (a, b) =>
          a.tier - b.tier ||
          compareCodePoints(a.label, b.label) ||
          compareCodePoints(a.record.entity.uri, b.record.entity.uri),
      )
      .map(({ record }) => record);
  };

  /**
   * Expand the prefixed convenience form (`"metro:Station"`) to an absolute
   * IRI. An absolute IRI passes through untouched: its scheme is never a
   * declared prefix.
   */
  const expandUri = (value: string): string => {
    const colon = value.indexOf(":");
    const ontology = dataset.ontologies.find(
      (candidate) => candidate.prefix === value.slice(0, colon),
    );
    return ontology === undefined
      ? value
      : `${ontology.namespace}${value.slice(colon + 1)}`;
  };

  // -------------------------------------------------------------------
  // The contract's six root fields. Nothing is added to Query: every type
  // this provider declares is reachable from here.
  // -------------------------------------------------------------------

  const rootValue: Record<string, unknown> = {
    node: (args: { id: string }) =>
      viewByUri.get(args.id) ?? nullableClassView(args.id),
    ontologies: () => dataset.ontologies.map(ontologyView),
    ontology: (args: { prefix: string }) => {
      const ontology = dataset.ontologies.find(
        (candidate) => candidate.prefix === args.prefix,
      );
      return ontology === undefined ? null : ontologyView(ontology);
    },
    ontologyClass: (args: { uri: string }) =>
      nullableClassView(expandUri(args.uri)),
    ontologyProperty: (args: { uri: string }) => {
      const property = propertyByUri.get(expandUri(args.uri));
      return property === undefined ? null : propertyView(property);
    },
    search: (args: SearchArgs) =>
      buildListView(
        searchRecords(args),
        (record) => record.entity.uri,
        (record) => record.view,
        args,
      ),
  };

  return { schema, rootValue, sdl };
};
