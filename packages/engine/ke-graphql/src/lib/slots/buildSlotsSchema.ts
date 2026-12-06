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
//
// `description` answers with its text and the things the text links to
// (readLinkTargets), and the same readers of the label and the description
// serve search, so a node is found by the very words its slots show.
// =============================================================================

import {
  GraphQLInt,
  type GraphQLInterfaceType,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLString,
} from "graphql";
import { toFull } from "../dataloader/uris.js";
import {
  type DescriptiveChains,
  headChain,
  type Lexical,
  resolveText,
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
import type { ClassLabelLoader } from "../tbox/createClassLabelLoader.js";
import { OWL_CLASS, OWL_CLASS_NODE } from "../tbox/metaClass.js";
import orderClassFields from "../tbox/orderClassFields.js";
import readLinkTargets from "./readLinkTargets.js";
import {
  type FactField,
  selectFactFields,
  toLexicals,
} from "./selectFactFields.js";

/** The typename the TBox gives a class's own `_meta` parent. */
const ONTOLOGY_CLASS_TYPENAME = "OntologyClass";

/**
 * An engine limit, not a rule of the contract: how many IRIs of one property
 * a pointer slot loads, in one batch, so a hostile value list cannot stall a
 * request. Far above any real property's values; past it the IRIs that sort
 * last are not tried.
 */
const MAX_POINTER_CANDIDATES = 1000;

/**
 * A rule of the contract: how many links of a text are read for its
 * mentions, so `mentions` holds at most this many things.
 */
const MAX_MENTION_LINKS = 100;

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

/** An `EntityText` value: the text, exactly as the graph holds it. */
interface TextValue {
  text: string;
}

/**
 * What the slots read, for search: a node's label and description in a
 * language, exactly as `label` and `description` answer them, and every
 * predicate either may be read from on any type.
 */
export interface SlotReaders {
  label(parent: EntityValue, lang: string): string;
  description(parent: EntityValue, lang: string): string | null;
  readonly labelPredicates: readonly string[];
  readonly descriptionPredicates: readonly string[];
}

/** The slots type, and its readers for search. */
export interface SlotsSchema {
  slots: GraphQLObjectType;
  readers: SlotReaders;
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

/**
 * A link target with its percent-escapes read, or as written when an escape
 * is broken.
 */
const decodeTarget = (target: string): string => {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
};

/** A null or omitted `lang` means the default, as everywhere on EntityMeta. */
const resolveLang = (args: LangArgs): string => args.lang ?? DEFAULT_LANG;

/** The display value of a fact: its best literal, else the IRI it holds. */
const resolveFactValue = (
  values: readonly TripleValue[],
  lang: string,
): string =>
  resolveText(toLexicals(values), lang) ??
  (values[0] as Extract<TripleValue, { kind: "uri" }>).value;

/**
 * Build the `EntitySlots` type (and the `EntityFact` and `EntityText` types
 * it answers with) over a compiled IR, with the readers search shares.
 * Resolvers read the frozen IR and the node's own triples; a pointer slot
 * that holds IRIs, and a text's links, resolve through the context's entity
 * loader.
 */
export default function buildSlotsSchema(
  mapped: MappedIR,
  nodeInterface: GraphQLInterfaceType,
  loadClassLabels: ClassLabelLoader,
): SlotsSchema {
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
      location: headChain(
        selectAnnotatedSource(classUri, ir, "locationFrom"),
        [],
      ),
      parent: headChain(
        selectAnnotatedSource(classUri, ir, "parentFrom"),
        PARENT_DEFAULTS,
      ),
      status: headChain(selectAnnotatedSource(classUri, ir, "statusFrom"), []),
      version: headChain(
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
      // Every mapped type and interface is minted from a class of the IR.
      facts: selectFactFields(
        orderClassFields(ir, ir.classes.get(type.owlUri) as ClassNode),
        type.fields.values(),
      ),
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
   * other than the node's own, are loaded in one batch (up to the engine's
   * MAX_POINTER_CANDIDATES) and the first in code-point order that names a
   * node answers.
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

  /**
   * The things a text mentions: the targets of its first MAX_MENTION_LINKS
   * links, each read as written, then with its percent-escapes read, each as
   * an IRI and then as a compact name of the namespace inventory; the first
   * reading that names a node, as `node(id:)` resolves it, wins. Every reading
   * is loaded in one batch. A thing comes once, in the order of its first
   * link; a link that names nothing is left out.
   */
  const selectMentions = async (
    text: string,
    ctx: CompilerContext,
  ): Promise<unknown[]> => {
    const readings = readLinkTargets(text, MAX_MENTION_LINKS).map((target) => {
      const decoded = decodeTarget(target);
      return [
        ...new Set(
          [
            target,
            decoded,
            toFull(target, mapped.namespaces),
            toFull(decoded, mapped.namespaces),
          ].filter((iri): iri is string => iri !== undefined),
        ),
      ];
    });
    const iris = [...new Set(readings.flat())];
    const nodes = await loadNodes(iris, ctx);
    const nodeOf = new Map(iris.map((iri, index) => [iri, nodes[index]]));
    const mentioned = new Map<string, unknown>();
    for (const reading of readings) {
      const iri = reading.find((candidate) => nodeOf.get(candidate) !== null);
      if (iri !== undefined && !mentioned.has(iri)) {
        mentioned.set(iri, nodeOf.get(iri));
      }
    }
    return [...mentioned.values()];
  };

  const entityText = new GraphQLObjectType<TextValue, CompilerContext>({
    name: "EntityText",
    description:
      "A text of the graph and the things of the graph it links to: Markdown inline links and autolinks whose target names a node, by IRI or compact name, percent-encoded or not.",
    fields: () => ({
      text: {
        type: new GraphQLNonNull(GraphQLString),
        description: "The text, exactly as the graph holds it.",
        resolve: (t) => t.text,
      },
      mentions: {
        type: new GraphQLNonNull(
          new GraphQLList(new GraphQLNonNull(nodeInterface)),
        ),
        description:
          "The things the text links to, in the order of their first link, each once: at most 100, read from the text's first 100 links. A link whose target names no thing is left out.",
        resolve: (t, _args, ctx: CompilerContext) =>
          selectMentions(t.text, ctx),
      },
    }),
  });

  const readLabel = (parent: EntityValue, lang: string): string =>
    resolveTitle(
      selectLexicals(parent.triples, chainsOf(parent.typename).title),
      lang,
      parent.uri,
      parent.typename,
    );
  const readDescription = (parent: EntityValue, lang: string): string | null =>
    resolveText(
      selectLexicals(parent.triples, chainsOf(parent.typename).description),
      lang,
    );
  const everyChain = [...chainsByType.values(), unmappedChains];
  const readers: SlotReaders = {
    label: readLabel,
    description: readDescription,
    labelPredicates: [...new Set(everyChain.flatMap((c) => c.title))],
    descriptionPredicates: [
      ...new Set(everyChain.flatMap((c) => c.description)),
    ],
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

  const slots = new GraphQLObjectType<EntityValue, CompilerContext>({
    name: "EntitySlots",
    description:
      "The same eight questions answered for every node, from rules in the graph: `graphql:titleFrom`, `commentFrom` and `definitionFrom` for label and description, `graphql:locationFrom`, `parentFrom`, `statusFrom` and `versionFrom` for the pointer slots, each with a standard-vocabulary default.",
    fields: () => ({
      label: {
        type: new GraphQLNonNull(GraphQLString),
        args: LANG_ARGS,
        description: "What it is called: exactly `_meta.title(lang)`. TOTAL.",
        resolve: (parent, args: LangArgs) =>
          readLabel(parent, resolveLang(args)),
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
          const labels = await loadClassLabels(node, ctx);
          return resolveTitle(
            labels,
            resolveLang(args),
            node.uri,
            ONTOLOGY_CLASS_TYPENAME,
          );
        },
      },
      description: {
        type: entityText,
        args: LANG_ARGS,
        description:
          "A sentence or two: the first predicate with a literal in the comment chain (`graphql:commentFrom`, rdfs:comment), then the definition chain (`graphql:definitionFrom`, skos:definition), then dcterms:description; its best literal for the language, with the things it links to. Null when none has one.",
        resolve: (parent, args: LangArgs): TextValue | null => {
          const text = readDescription(parent, resolveLang(args));
          return text === null ? null : { text };
        },
      },
      facts: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(fact))),
        args: {
          first: { type: GraphQLInt, default: { value: DEFAULT_FACT_COUNT } },
        },
        description:
          "The few properties worth showing: the node's single-valued literal fields, in `_meta.fields` order, without the ones that answered label and description, cut to `first`.",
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

  return { slots, readers };
}
