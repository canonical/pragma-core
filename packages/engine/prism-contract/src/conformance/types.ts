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
  readonly type: string;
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

/** Every slot of one node, as every provider must answer it. */
export interface ConformanceSlots {
  readonly label: string;
  readonly labelFr: string;
  readonly category: string;
  readonly categoryFr: string;
  readonly description: string | null;
  readonly descriptionFr: string | null;
  readonly facts: readonly ConformanceFact[];
  readonly location: ConformanceFact | null;
  readonly parent: ConformanceFact | null;
  readonly status: ConformanceFact | null;
  readonly version: ConformanceFact | null;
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
  readonly expected: Readonly<Record<string, ConformanceSlots>>;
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
}
