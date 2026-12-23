/**
 * Whether the token resolver's modifiers and the graph's modifier families agree.
 *
 * A family's name is its resolver key, so where a family and a resolver modifier share
 * a name, the resolver's contexts and the family's values must be the same set. Both
 * sides are read as data: the families from the design-system Turtle under `data/`,
 * the resolver from the token ontology's S1 stratum, which is the resolver written as
 * RDF and which `@canonical/token-ontology` keeps byte-for-byte equal to what its
 * populator derives from the resolver.
 *
 * One identifier per value: the snake-case segment of its IRI. The resolver spells its
 * names in camelCase (`inProgress`), so they are converted before the comparison.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Parser, type Quad } from "n3";
import { glob } from "tinyglobby";
import { NAMESPACES, PREDICATES } from "../constants.js";
import { STRATA } from "./symbols.js";

const W3C_TOKENS = `${NAMESPACES.dt}w3c-tokens/`;
const RESOLVER_MODIFIER = `${W3C_TOKENS}ResolverModifier`;
const RESOLVER_CONTEXT = `${W3C_TOKENS}context`;
const RESOLVER_NAME = `${W3C_TOKENS}name`;
const MODIFIER_FAMILY = `${NAMESPACES.ds}ModifierFamily`;
const HAS_MODIFIER = `${NAMESPACES.ds}hasModifier`;

/** The resolver context that stands for "no value", which a family does not list. */
const NONE_CONTEXT = "none";

/** A named set of values: a family and its modifiers, or a resolver modifier and its contexts. */
export interface ValueSet {
  /** The set's identifier, as the snake-case segment of a family IRI. */
  name: string;
  /** The values' identifiers, as snake-case IRI segments. */
  values: ReadonlySet<string>;
}

/** A family whose values differ from the contexts of the resolver modifier it names. */
export interface ValueSetMismatch {
  /** The family's identifier. */
  name: string;
  /** Contexts the resolver has and the family does not, sorted. */
  onlyInResolver: string[];
  /** Values the family has and the resolver does not, sorted. */
  onlyInGraph: string[];
}

/** Convert a camelCase resolver name to the snake-case segment of an IRI. */
export function toSnakeCase(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);
}

/** Read the last dotted segment of an IRI: `ds:global.modifier.layer1` gives `layer1`. */
function readSegment(iri: string): string {
  return iri.slice(iri.lastIndexOf(".") + 1);
}

/** Collect each object of `predicate` per subject. */
function groupObjects(
  quads: readonly Quad[],
  predicate: string,
): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const quad of quads) {
    if (quad.predicate.value === predicate) {
      groups.set(quad.subject.value, [
        ...(groups.get(quad.subject.value) ?? []),
        quad.object.value,
      ]);
    }
  }
  return groups;
}

/** List the subjects typed with `type`. */
function listTyped(quads: readonly Quad[], type: string): string[] {
  return quads
    .filter(
      (quad) =>
        quad.predicate.value === PREDICATES.type && quad.object.value === type,
    )
    .map((quad) => quad.subject.value);
}

/**
 * List every modifier family with its values, read from `ds:hasModifier`.
 *
 * A family with no values is listed with an empty set, so a family that has lost its
 * values still meets its resolver modifier.
 */
export function listFamilies(quads: readonly Quad[]): ValueSet[] {
  const values = groupObjects(quads, HAS_MODIFIER);
  return listTyped(quads, MODIFIER_FAMILY).map((family) => ({
    name: readSegment(family),
    values: new Set((values.get(family) ?? []).map(readSegment)),
  }));
}

/** List every resolver modifier with its contexts, less `none`, in snake case. */
export function listResolverModifiers(quads: readonly Quad[]): ValueSet[] {
  const names = new Map(
    quads
      .filter((quad) => quad.predicate.value === RESOLVER_NAME)
      .map((quad) => [quad.subject.value, quad.object.value]),
  );
  const contexts = groupObjects(quads, RESOLVER_CONTEXT);
  return listTyped(quads, RESOLVER_MODIFIER).map((modifier) => ({
    name: toSnakeCase(names.get(modifier) ?? readSegment(modifier)),
    values: new Set(
      (contexts.get(modifier) ?? [])
        .map((context) => names.get(context) ?? readSegment(context))
        .filter((context) => context !== NONE_CONTEXT)
        .map(toSnakeCase),
    ),
  }));
}

/**
 * Compare each family with the resolver modifier of the same name.
 *
 * A family with no resolver modifier (a Mode family without tokens yet) and a resolver
 * modifier with no family (breakpoint, product) are not compared: only a pair that
 * shares a name can disagree.
 */
export function compareValueSets(
  families: readonly ValueSet[],
  resolverModifiers: readonly ValueSet[],
): ValueSetMismatch[] {
  const resolver = new Map(resolverModifiers.map((set) => [set.name, set]));
  return families.flatMap((family) => {
    const modifier = resolver.get(family.name);
    if (modifier === undefined) {
      return [];
    }
    const onlyInResolver = [...modifier.values]
      .filter((value) => !family.values.has(value))
      .sort();
    const onlyInGraph = [...family.values]
      .filter((value) => !modifier.values.has(value))
      .sort();
    return onlyInResolver.length === 0 && onlyInGraph.length === 0
      ? []
      : [{ name: family.name, onlyInResolver, onlyInGraph }];
  });
}

/**
 * Read the families under `dataDir` and the resolver modifiers of the installed token
 * ontology, and compare them.
 *
 * @param dataDir - The design-system data directory, holding `<tier>/modifier_family/`.
 * @returns The families that disagree with their resolver modifier.
 * @note Impure — reads the family Turtle files and the S1 stratum from disk.
 */
export async function checkModifierAxes(
  dataDir: string,
): Promise<ValueSetMismatch[]> {
  const files = await glob("*/modifier_family/*.ttl", {
    cwd: dataDir,
    absolute: true,
  });
  const familyQuads = files
    .sort()
    .flatMap((file) => new Parser().parse(readFileSync(file, "utf-8")));
  const s1 = fileURLToPath(import.meta.resolve(STRATA.s1));
  const resolverQuads = new Parser().parse(readFileSync(s1, "utf-8"));
  return compareValueSets(
    listFamilies(familyQuads),
    listResolverModifiers(resolverQuads),
  );
}
