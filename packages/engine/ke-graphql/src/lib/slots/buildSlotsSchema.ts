// =============================================================================
// Slots: the eight questions every node answers the same way — label,
// category, description, facts, location, parent, status, version — so a
// consumer can show any kind of thing without knowing its type. `EntityMeta`
// carries them as `slots: EntitySlots!`; its value is the EntityMeta parent itself.
//
// Each slot reads a predicate chain fixed once per GraphQL type, here at build
// time. The class's annotated source (graphql:titleFrom, commentFrom,
// definitionFrom for the prose slots; graphql:locationFrom, parentFrom,
// statusFrom, versionFrom for the pointer slots; nearest ancestor wins) heads
// the chain, and a standard-vocabulary default follows, so a graph with no
// rules still answers what it honestly can.
// =============================================================================

import type { SelectResult, SPARQL, Store } from "@canonical/ke";
import {
  GraphQLInt,
  type GraphQLInterfaceType,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLString,
} from "graphql";
import {
  type DescriptiveChains,
  type Lexical,
  resolveLiteral,
  resolveTitle,
  selectAnnotatedSource,
  selectDescriptiveChains,
  selectLexicals,
  selectSpeakingPredicate,
} from "../resolver/index.js";
import {
  type ClassNode,
  type CompilerContext,
  DCTERMS_DESCRIPTION,
  DCTERMS_IS_PART_OF,
  DEFAULT_FACT_COUNT,
  DEFAULT_LANG,
  type EntityValue,
  getLocalName,
  LANG_ARGS,
  type MappedIR,
  OWL_VERSION_INFO,
  RDFS_LABEL,
  SKOS_BROADER,
  type TripleValue,
} from "../shared/index.js";
import { OWL_CLASS, OWL_CLASS_NODE } from "../tbox/metaClass.js";
import {
  type FactField,
  selectFactFields,
  toLexicals,
} from "./selectFactFields.js";

/** The typename the TBox gives a class's own `_meta` parent. */
const ONTOLOGY_CLASS_TYPENAME = "OntologyClass";

/**
 * How many IRIs of one property a pointer slot examines before it moves on,
 * so a property holding thousands of IRIs that name nothing cannot stall a
 * request.
 */
const MAX_POINTER_CANDIDATES = 16;

/** The defaults of the pointer slots that have one. */
const PARENT_DEFAULTS = [SKOS_BROADER, DCTERMS_IS_PART_OF];
const VERSION_DEFAULTS = [OWL_VERSION_INFO];

/** Arguments of the language-tagged fields. */
interface LangArgs {
  lang?: string | null;
}

/** Arguments of `EntitySlots.facts`. */
interface FactArgs {
  first?: number | null;
}

/** A `EntityFact` value: its name, its literals or the one IRI, and its node. */
interface FactValue {
  name: string;
  values: readonly TripleValue[];
  node: unknown;
}

/** Every chain the slots of one type read. */
interface SlotChains {
  /** The title chain: what `label` reads and `facts` leaves out. */
  title: readonly string[];
  /** The comment chain, then the definition chain, then dcterms:description. */
  description: readonly string[];
  location: readonly string[];
  parent: readonly string[];
  status: readonly string[];
  version: readonly string[];
  /** The fact candidates, in display order. */
  facts: readonly FactField[];
}

/** A null or omitted `lang` means the default, as everywhere on EntityMeta. */
const resolveLang = (args: LangArgs): string => args.lang ?? DEFAULT_LANG;

/** A chain headed by an annotated source, when there is one. */
const headed = (
  head: string | undefined,
  chain: readonly string[],
): readonly string[] => (head ? [...new Set([head, ...chain])] : chain);

/** The display value of a fact: its best literal, else the IRI it holds. */
const resolveFactValue = (
  values: readonly TripleValue[],
  lang: string,
): string =>
  resolveLiteral(toLexicals(values), lang) ??
  (values[0] as Extract<TripleValue, { kind: "uri" }>).value;

/**
 * Build the `EntitySlots` type (and the `EntityFact` type it answers with) over a compiled
 * IR. Resolvers read the frozen IR and the node's own triples; a pointer slot
 * that holds IRIs resolves them through the context's entity loader.
 */
export default function buildSlotsSchema(
  mapped: MappedIR,
  nodeInterface: GraphQLInterfaceType,
): GraphQLObjectType {
  const { ir } = mapped;

  /** The class a parent is an instance of: `_meta.type`'s answer. */
  const classOf = (parent: EntityValue): ClassNode | undefined => {
    if (parent.typename === ONTOLOGY_CLASS_TYPENAME) {
      return OWL_CLASS_NODE;
    }
    const classUri = mapped.nameMap.toOWL(parent.typename);
    return classUri ? ir.classes.get(classUri) : undefined;
  };

  // The field each property answers to on each class, so a slot names its
  // property exactly as `ClassProperty.name` does: the emitted field name,
  // else the property's local name.
  const fieldNames = new Map<string, ReadonlyMap<string, string>>();
  const fallbackChains = (classUri: string | undefined): SlotChains => {
    const descriptive: DescriptiveChains = selectDescriptiveChains(
      classUri,
      ir,
    );
    return {
      title: descriptive.title,
      description: [
        ...new Set([
          ...descriptive.comment,
          ...descriptive.definition,
          DCTERMS_DESCRIPTION,
        ]),
      ],
      location: headed(selectAnnotatedSource(classUri, ir, "locationFrom"), []),
      parent: headed(
        selectAnnotatedSource(classUri, ir, "parentFrom"),
        PARENT_DEFAULTS,
      ),
      status: headed(selectAnnotatedSource(classUri, ir, "statusFrom"), []),
      version: headed(
        selectAnnotatedSource(classUri, ir, "versionFrom"),
        VERSION_DEFAULTS,
      ),
      facts: [],
    };
  };
  const chainsByType = new Map<string, SlotChains>();
  for (const type of [
    ...mapped.types.values(),
    ...mapped.interfaces.values(),
  ]) {
    chainsByType.set(type.graphqlName, {
      ...fallbackChains(type.owlUri),
      facts: selectFactFields(type.fields.values()),
    });
    fieldNames.set(
      type.owlUri,
      new Map(
        [...type.fields.values()].map((field) => [
          field.owlUri,
          field.graphqlName,
        ]),
      ),
    );
  }
  const unmappedChains = fallbackChains(undefined);
  const chainsOf = (typename: string): SlotChains =>
    chainsByType.get(typename) ?? unmappedChains;

  // A class's labels in every language, read from the store once per class
  // per request. The compiled IR keeps one label per class, picked from
  // whichever row came first, so it can answer neither a language nor the
  // same label twice; the store holds them all.
  const labelsByContext = new WeakMap<
    CompilerContext,
    Map<string, Promise<Lexical[]>>
  >();
  const loadClassLabels = (
    classUri: string,
    ctx: CompilerContext,
  ): Promise<Lexical[]> => {
    let cache = labelsByContext.get(ctx);
    if (cache === undefined) {
      cache = new Map();
      labelsByContext.set(ctx, cache);
    }
    let labels = cache.get(classUri);
    if (labels === undefined) {
      labels = Promise.resolve(ctx.store).then(async (store: Store) => {
        // A SELECT always answers select-shaped.
        const result = (await store.query(
          `SELECT ?label WHERE { <${classUri}> <${RDFS_LABEL}> ?label }` as SPARQL<string>,
        )) as SelectResult;
        return result.termBindings.flatMap((row) => {
          const term = row.label;
          return term?.termType === "Literal"
            ? [{ value: term.value, lang: term.language ?? "" }]
            : [];
        });
      });
      cache.set(classUri, labels);
    }
    return labels;
  };

  /**
   * The nodes the IRIs name, as `node(id:)` resolves them, in the same order:
   * the entities in one batch through the loader, then the classes.
   */
  const loadNodes = async (
    iris: readonly string[],
    ctx: CompilerContext,
  ): Promise<unknown[]> => {
    const entities = await ctx.entityLoader.loadMany(iris);
    return iris.map((iri, index) => {
      const entity = entities[index];
      if (
        entity !== null &&
        entity !== undefined &&
        !(entity instanceof Error)
      ) {
        return entity;
      }
      return ir.classes.get(iri) ?? (iri === OWL_CLASS ? OWL_CLASS_NODE : null);
    });
  };

  /**
   * The fact one pointer slot answers with. The chain is walked in order: a
   * predicate with a literal answers with its literals; otherwise its IRIs,
   * other than the node's own, are tried in code-point order, at most
   * MAX_POINTER_CANDIDATES of them, and the first that names a node answers.
   * A predicate whose IRIs name no node is skipped, so the slot never points
   * at nothing, and is null when no predicate answers. A single- and a
   * multi-valued property read the same way.
   */
  const selectPointer = async (
    parent: EntityValue,
    chain: readonly string[],
    ctx: CompilerContext,
  ): Promise<FactValue | null> => {
    const classUri = classOf(parent)?.uri;
    const nameOf = (predicate: string): string =>
      (classUri === undefined
        ? undefined
        : fieldNames.get(classUri)?.get(predicate)) ?? getLocalName(predicate);
    for (const predicate of chain) {
      const values = parent.triples.get(predicate) ?? [];
      const literals = values.filter((value) => value.kind === "literal");
      if (literals.length > 0) {
        return { name: nameOf(predicate), values: literals, node: null };
      }
      const iris = [
        ...new Set(
          values.flatMap((value) =>
            value.kind === "uri" && value.value !== parent.uri
              ? [value.value]
              : [],
          ),
        ),
      ]
        .sort()
        .slice(0, MAX_POINTER_CANDIDATES);
      if (iris.length === 0) {
        continue;
      }
      const nodes = await loadNodes(iris, ctx);
      const index = nodes.findIndex((node) => node !== null);
      if (index !== -1) {
        return {
          name: nameOf(predicate),
          values: [{ kind: "uri", value: iris[index] as string }],
          node: nodes[index],
        };
      }
    }
    return null;
  };

  const fact = new GraphQLObjectType<FactValue, CompilerContext>({
    name: "EntityFact",
    description:
      "One property value a node shows: the name it answers to, its display value, and the node it names when the value is an IRI.",
    fields: () => ({
      name: {
        type: new GraphQLNonNull(GraphQLString),
        description:
          "The field name of the property on this node's class, exactly as `ClassProperty.name` gives it.",
        resolve: (f) => f.name,
      },
      value: {
        type: new GraphQLNonNull(GraphQLString),
        args: LANG_ARGS,
        description:
          "TOTAL display value: the best literal for the language (exact tag, else untagged, else any tag), else the IRI of the node it names.",
        resolve: (f, args: LangArgs) =>
          resolveFactValue(f.values, resolveLang(args)),
      },
      node: {
        type: nodeInterface,
        description:
          "The node the value names. Null for a literal: a slot whose IRIs name no node answers null instead.",
        resolve: (f) => f.node,
      },
    }),
  });

  const pointer = (
    slot: "location" | "parent" | "status" | "version",
    description: string,
  ) => ({
    type: fact,
    description,
    resolve: (parent: EntityValue, _args: unknown, ctx: CompilerContext) =>
      selectPointer(parent, chainsOf(parent.typename)[slot], ctx),
  });

  return new GraphQLObjectType<EntityValue, CompilerContext>({
    name: "EntitySlots",
    description:
      "The same eight questions answered for every node, from rules in the graph: `graphql:titleFrom`, `commentFrom` and `definitionFrom` for label and description, `graphql:locationFrom`, `parentFrom`, `statusFrom` and `versionFrom` for the pointer slots, each with a standard-vocabulary default.",
    fields: () => ({
      label: {
        type: new GraphQLNonNull(GraphQLString),
        args: LANG_ARGS,
        description: "What it is called: exactly `_meta.title(lang)`. TOTAL.",
        resolve: (parent, args: LangArgs) =>
          resolveTitle(
            selectLexicals(parent.triples, chainsOf(parent.typename).title),
            resolveLang(args),
            parent.uri,
            parent.typename,
          ),
      },
      category: {
        type: new GraphQLNonNull(GraphQLString),
        args: LANG_ARGS,
        description:
          "What kind of thing it is: the rdfs:label of its most specific class in the requested language (exact tag, else untagged, else any tag), else the class's local name. TOTAL.",
        resolve: async (parent, args: LangArgs, ctx: CompilerContext) => {
          const node = classOf(parent);
          if (node === undefined) {
            return parent.typename;
          }
          // The meta-class is no class of the graph: its label is the IR's.
          const labels =
            node === OWL_CLASS_NODE
              ? [{ value: OWL_CLASS_NODE.label, lang: "" }]
              : await loadClassLabels(node.uri, ctx);
          return resolveTitle(
            labels,
            resolveLang(args),
            node.uri,
            ONTOLOGY_CLASS_TYPENAME,
          );
        },
      },
      description: {
        type: GraphQLString,
        args: LANG_ARGS,
        description:
          "A sentence or two: the first predicate with a literal in the comment chain (`graphql:commentFrom`, rdfs:comment), then the definition chain (`graphql:definitionFrom`, skos:definition), then dcterms:description; its best literal for the language. Null when none has one.",
        resolve: (parent, args: LangArgs) =>
          resolveLiteral(
            selectLexicals(
              parent.triples,
              chainsOf(parent.typename).description,
            ),
            resolveLang(args),
          ),
      },
      facts: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(fact))),
        args: {
          first: { type: GraphQLInt, default: { value: DEFAULT_FACT_COUNT } },
        },
        description:
          "The few properties worth showing: the node's single-valued literal fields, by field name, without the ones that answered label and description, cut to `first`.",
        resolve: (parent, args: FactArgs) => {
          const chains = chainsOf(parent.typename);
          const used = new Set([
            selectSpeakingPredicate(parent.triples, chains.title),
            selectSpeakingPredicate(parent.triples, chains.description),
          ]);
          return chains.facts
            .filter((candidate) => !used.has(candidate.predicate))
            .flatMap((candidate): FactValue[] => {
              const values = (
                parent.triples.get(candidate.predicate) ?? []
              ).filter((value) => value.kind === "literal");
              return values.length > 0
                ? [{ name: candidate.name, values, node: null }]
                : [];
            })
            .slice(0, Math.max(0, args.first ?? DEFAULT_FACT_COUNT));
        },
      },
      location: pointer(
        "location",
        "Where it lives: the value of the class's `graphql:locationFrom` property. Null with no rule.",
      ),
      parent: pointer(
        "parent",
        "What it belongs to: the class's `graphql:parentFrom` property, else skos:broader, else dcterms:isPartOf.",
      ),
      status: pointer(
        "status",
        "Its state: the value of the class's `graphql:statusFrom` property. Null with no rule.",
      ),
      version: pointer(
        "version",
        "Its version: the class's `graphql:versionFrom` property, else owl:versionInfo.",
      ),
    }),
  });
}
