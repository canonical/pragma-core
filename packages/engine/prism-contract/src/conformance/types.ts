/**
 * Types of the conformance tools: the corpus every provider must answer
 * identically, and the callback a provider is reached through.
 *
 * Type-only: no runtime code lives here, which is why the coverage config
 * excludes this file.
 */

/**
 * How the conformance tools reach a provider: an operation's text and its
 * variables in, the execution result out. Text, never a schema object, so a
 * provider built on any graphql copy can be checked.
 */
export type ConformanceExecute = (
  source: string,
  variables?: Readonly<Record<string, unknown>>,
) => Promise<{
  readonly data?: Readonly<Record<string, unknown>> | null;
  readonly errors?: readonly { readonly message: string }[];
}>;

/** A property value in the corpus: a literal, or a reference to a node. */
export type ConformanceValue =
  | {
      readonly literal: string;
      readonly lang?: string;
      readonly datatype?: "integer";
    }
  | { readonly iri: string };

/** A class-to-property rule of the corpus, named as the `graphql:` term is. */
export type ConformanceRuleName =
  | "titleFrom"
  | "labelFrom"
  | "commentFrom"
  | "definitionFrom"
  | "locationFrom"
  | "parentFrom"
  | "statusFrom"
  | "versionFrom";

/** A class of the corpus. */
export interface ConformanceClass {
  readonly iri: string;
  /** rdfs:label, by language tag; "" is untagged. */
  readonly labels: Readonly<Record<string, string>>;
  readonly superclasses: readonly string[];
  readonly rules: Readonly<Partial<Record<ConformanceRuleName, string>>>;
}

/** A property of the corpus, declared on the root class. */
export interface ConformanceProperty {
  readonly iri: string;
  readonly range: "string" | "integer" | "node";
  /** Whether a node holds at most one value of it. */
  readonly singular: boolean;
}

/** A node of the corpus: its class and every value it holds, by predicate. */
export interface ConformanceNode {
  readonly iri: string;
  /**
   * The class it is served as: of the classes it is asserted with, the one
   * with the most ancestors, then the least IRI in code-point order.
   */
  readonly type: string;
  /**
   * Every class it is asserted with, in the order they are written, when
   * there is more than `type`.
   */
  readonly types?: readonly string[];
  readonly values: Readonly<Record<string, readonly ConformanceValue[]>>;
}

/**
 * A fact as the corpus expects it. `property` stands for the provider's own
 * name for that property on the node's class (`ClassProperty.name`), else
 * its local name: the name is the provider's to choose.
 */
export interface ConformanceFact {
  readonly property: string;
  readonly value: string;
  /** `value(lang: "fr")`. */
  readonly valueFr: string;
  readonly node: string | null;
}

/**
 * Every slot of one node, as every provider must answer it, and the title
 * and label of the node's class (`_meta.type._meta`), which must name the
 * class exactly as `category` does.
 */
export interface ConformanceSlots {
  readonly classTitle: string;
  readonly classTitleFr: string;
  readonly classLabel: string | null;
  readonly classLabelFr: string | null;
  readonly label: string;
  readonly labelFr: string;
  readonly category: string;
  readonly categoryFr: string;
  readonly description: string | null;
  readonly descriptionFr: string | null;
  /** The IRIs of the things `description` mentions, in order. */
  readonly mentions: readonly string[];
  readonly facts: readonly ConformanceFact[];
  readonly location: ConformanceFact | null;
  readonly parent: ConformanceFact | null;
  readonly status: ConformanceFact | null;
  readonly version: ConformanceFact | null;
}

/**
 * A provider convenience the contract does not require. `localNameTiers`:
 * a node with no labelling predicate is labelled from its class's own String
 * property named `name`, then `title`, and described from one named
 * `summary`, then `description`.
 */
export type ConformanceOption = "localNameTiers";

/** Options of `checkCorpusSlots`. */
export interface CheckCorpusSlotsOptions {
  /** The provider conveniences the provider implements, checked as well. */
  readonly optional?: readonly ConformanceOption[];
}

/** One search and every thing it must find, best match first. */
export interface ConformanceSearch {
  readonly text: string;
  /** `search(lang:)`; the default when absent. */
  readonly lang?: string;
  /** The IRIs found, in order, at most one full page. */
  readonly matches: readonly string[];
}

/** A small graph, and the slots every provider must answer for each node. */
export interface ConformanceCorpus {
  /** The namespace every corpus term lives in. */
  readonly namespace: string;
  /** The prefix a provider may bind to it. */
  readonly prefix: string;
  readonly classes: readonly ConformanceClass[];
  readonly properties: readonly ConformanceProperty[];
  readonly nodes: readonly ConformanceNode[];
  /** What every provider must answer, by node. */
  readonly required: Readonly<Record<string, ConformanceSlots>>;
  /** The superclasses each class lists, in order, by class. */
  readonly superclasses: Readonly<Record<string, readonly string[]>>;
  /** The subclasses each class lists, in order, by class. */
  readonly subclasses: Readonly<Record<string, readonly string[]>>;
  /** Searches, and the things each finds, in order. */
  readonly search: readonly ConformanceSearch[];
  /** What a provider that implements an option must answer, by node. */
  readonly optional: Readonly<
    Record<ConformanceOption, Readonly<Record<string, ConformanceSlots>>>
  >;
}

/**
 * Values for the arguments the contract makes required, which
 * {@link checkContractFields} cannot invent: real things of the provider's
 * graph.
 */
export interface ContractFieldSample {
  /** The absolute IRI of an entity, for `node(id:)`. */
  readonly node: string;
  /** A prefix the provider serves, for `ontology(prefix:)`. */
  readonly prefix: string;
  /** A class, for `ontologyClass(uri:)`. */
  readonly ontologyClass: string;
  /** A property, for `ontologyProperty(uri:)`. */
  readonly ontologyProperty: string;
  /** A field name of the entity's class, for `EntityMeta.field(name:)`. */
  readonly field: string;
  /** A text that finds at least one thing, for `search(text:)`. */
  readonly search: string;
}

/** How a check reaches one connection: its operation, variables and place. */
export interface PagedTarget {
  /** What the failures name. */
  readonly label: string;
  /**
   * An operation that declares `$first: Int` and `$after: String`, passes them
   * to the connection, and selects it with `PAGE_SELECTION`, or with the same
   * selection aliasing another key as `uri`.
   */
  readonly source: string;
  readonly variables: Readonly<Record<string, unknown>>;
  /** The connection in the result's data, or null when it is missing. */
  readonly read: (data: Readonly<Record<string, unknown>>) => unknown;
}
