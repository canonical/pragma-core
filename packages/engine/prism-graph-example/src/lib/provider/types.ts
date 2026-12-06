/**
 * The shapes of the example dataset, and of the provider it is served through.
 *
 * Type-only: no runtime code, which is why the coverage config excludes this
 * file. Everything here describes INERT data — dataset.ts contains records of
 * these shapes and nothing else, no functions. All view construction lives in
 * createExampleProvider.ts, so "a provider is some code and a data file"
 * stays literally true.
 */

import type { GraphQLSchema } from "graphql";

/**
 * Literals keyed by BCP-47 language tag. The empty-string key is the untagged
 * literal — the one a non-RDF provider would simply call "the value".
 */
export type LangMap = Readonly<Record<string, string>>;

/** How a property relates its subject to its object. Mirrors `PropertyKind`. */
export type ExamplePropertyKind = "DATATYPE" | "OBJECT" | "ANNOTATION";

/** A property in the TBox. */
export interface ExampleProperty {
  readonly uri: string;
  readonly labels?: LangMap;
  readonly definitions?: LangMap;
  /** IRI of the class this property applies to, or absent for a global one. */
  readonly domain?: string;
  /** Stringly-typed by the contract: `"String"`, `"Int"`, `"metro:Line"`, … */
  readonly range: string;
  readonly kind: ExamplePropertyKind;
  readonly functional: boolean;
  /** IRI of the property that reads this one backwards, if any. */
  readonly inverse?: string;
}

/** Class-scoped cardinality: a fact about a (class, property) pair. */
export interface ExampleClassProperty {
  /** IRI of the property. */
  readonly property: string;
  readonly required: boolean;
  readonly singular: boolean;
}

/**
 * The name of a class-to-property rule: which property answers a descriptive
 * field or a slot. The same eight rules a graph states with the `graphql:`
 * terms of the same names.
 */
export type ExampleRuleName =
  | "titleFrom"
  | "labelFrom"
  | "commentFrom"
  | "definitionFrom"
  | "locationFrom"
  | "parentFrom"
  | "statusFrom"
  | "versionFrom";

/**
 * The rules a class states, each naming a property by IRI. Inherited by
 * subclasses: the class's own rule wins, else the nearest ancestor's.
 */
export type ExampleRules = Readonly<Partial<Record<ExampleRuleName, string>>>;

/** A class in the TBox. */
export interface ExampleClass {
  readonly uri: string;
  readonly labels?: LangMap;
  readonly definitions?: LangMap;
  readonly comments?: LangMap;
  /**
   * IRIs of the direct superclasses, if any. `OntologyClass.superclass` is
   * the first.
   */
  readonly superclasses?: readonly string[];
  readonly isAbstract: boolean;
  /** Cardinality declared ON this class; ancestors' arrive as inherited. */
  readonly properties: readonly ExampleClassProperty[];
  readonly rules?: ExampleRules;
}

/** A loaded namespace. */
export interface ExampleOntology {
  readonly prefix: string;
  readonly namespace: string;
  readonly label?: string;
}

/** An embeddable coordinate pair. No IRI — deliberately not an entity. */
export interface ExampleGeoPoint {
  readonly latitude: number;
  readonly longitude: number;
}

/** A reference to another entity, by its IRI. */
export interface ExampleRef {
  readonly ref: string;
}

/** A literal in a language. A plain string or number is untagged. */
export interface ExampleText {
  readonly text: string;
  readonly lang: string;
}

/** One value of a property: a literal, a reference, or an embedded point. */
export type ExampleValue =
  | string
  | number
  | ExampleText
  | ExampleRef
  | ExampleGeoPoint;

/** One instance-level record. */
export interface ExampleEntity {
  readonly uri: string;
  /** IRI of this entity's class. Non-optional: EntityMeta.type is non-null. */
  readonly type: string;
  /**
   * GraphQL type name — what `defaultTypeResolver` reads off the view. An
   * instance of a class with no type of its own is a `Thing`.
   */
  readonly typename: "Line" | "Station" | "Interchange" | "Zone" | "Thing";
  /** rdfs:label. */
  readonly labels?: LangMap;
  /** rdfs:comment. */
  readonly comments?: LangMap;
  /** skos:definition. */
  readonly definitions?: LangMap;
  /** Every other property's values, by property IRI. */
  readonly values?: Readonly<Record<string, readonly ExampleValue[]>>;
}

/** The whole dataset: a TBox and an ABox. */
export interface ExampleDataset {
  readonly ontologies: readonly ExampleOntology[];
  readonly classes: readonly ExampleClass[];
  readonly properties: readonly ExampleProperty[];
  readonly entities: readonly ExampleEntity[];
}

/**
 * An executable provider. `rootValue` rather than a resolver map: graphql-js's
 * `defaultFieldResolver` invokes a function-valued property as
 * `source[field](args, context, info)`, and `defaultTypeResolver` reads
 * `__typename`, so plain objects carrying zero-argument arrow functions cover
 * every field this contract declares. There is no resolver map anywhere in
 * this package.
 */
export interface ExampleProvider {
  readonly schema: GraphQLSchema;
  readonly rootValue: Record<string, unknown>;
  /** The exact SDL `schema` was built from — contract first, extension after. */
  readonly sdl: string;
}
