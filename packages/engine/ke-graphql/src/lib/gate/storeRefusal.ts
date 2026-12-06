import {
  describeValidationResult,
  type SelectResult,
  type Store,
  type Term,
  type ValidationReport,
} from "@canonical/ke";
import type { GraphQLSchema } from "graphql";

const SH_VIOLATION = "http://www.w3.org/ns/shacl#Violation";
const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";
const RDFS_SUBCLASS_OF = "http://www.w3.org/2000/01/rdf-schema#subClassOf";

/** Why a schema that promises required fields non-null cannot serve a store. */
export interface StoreRefusal {
  /**
   * - `"unvalidated"`: the store does not validate itself (`validation: "off"`).
   * - `"validating"`: a reload is under way and its run is not recorded yet.
   * - `"failed"`: the run could not complete (an unreadable shape).
   * - `"violations"`: the run has a result at sh:Violation.
   * - `"hidden-instances"`: the store holds instances no type of the schema
   *   can serve (a direct instance of a class declared abstract, a blank
   *   node of a class not declared embeddable), which would otherwise vanish.
   * - `"shapes-changed"`: the run enforced other shapes than the ones the
   *   schema was promoted from.
   * - `"schema-changed"`: the store reloaded into shapes or definitions that
   *   compile to a different schema than the one serving the operation.
   * - `"reloaded"`: the store reloaded after the operation's context was made,
   *   or while the operation ran.
   */
  reason:
    | "unvalidated"
    | "validating"
    | "failed"
    | "violations"
    | "hidden-instances"
    | "shapes-changed"
    | "schema-changed"
    | "reloaded";
  /**
   * One sentence for the operator: the count and the first thing and
   * property, or the first hidden instance and its class. It names data:
   * a server logs it, and GraphQL answers only with `details` where the
   * report may be shown.
   */
  message: string;
  /** The number of results at sh:Violation (0 when the run has none). */
  violations: number;
  /** What the message names, as data. */
  details?: Record<string, unknown>;
}

/** The classes a schema serves, recorded on it by the compiler. */
export interface ServedClasses {
  abstract: readonly string[];
  concrete: readonly string[];
  embeddable: readonly string[];
}

/** What a schema that promises required fields records on its extensions. */
export interface ValidatedStoreMarker {
  validatedStore: true;
  /** The report, and so the refusal's details, may be shown to a client. */
  exposeReport: boolean;
  /** The digest of the definitions' shapes the schema was promoted from. */
  shapesDigest?: string;
  served: ServedClasses;
}

/** The marker of a schema that promises required fields, or undefined. */
export const readMarker = (
  schema: GraphQLSchema,
): ValidatedStoreMarker | undefined => {
  const marker = (schema.extensions as { keGraphql?: ValidatedStoreMarker })
    .keGraphql;
  return marker?.validatedStore === true ? marker : undefined;
};

/** The refusal a run's own results decide, once per run. */
const byRun = new WeakMap<
  ValidationReport,
  { refusal: StoreRefusal | undefined }
>();

const refusalOfRun = (
  run: ValidationReport,
  store: Store,
): StoreRefusal | undefined => {
  if (run.error !== undefined) {
    return {
      reason: "failed",
      message: `The store could not validate its data: ${run.error}`,
      violations: 0,
      details: { error: run.error },
    };
  }
  const violations = run.results.filter(
    (result) => result.severity === SH_VIOLATION,
  );
  const [first] = violations;
  if (first === undefined) {
    return undefined;
  }
  const described = describeValidationResult(first, {
    prefixes: store.prefixes,
  });
  const sentence = /[.!?]$/.test(described.message)
    ? described.message
    : `${described.message}.`;
  const where = described.property
    ? `${described.thing}, ${described.property}`
    : described.thing;
  return {
    reason: "violations",
    message: `The store does not conform to its shapes: ${violations.length} ${violations.length === 1 ? "violation" : "violations"}, the first on ${where}: ${sentence} Query \`validation\` for the report.`,
    violations: violations.length,
    details: {
      first: {
        focus: first.focus.termType === "NamedNode" ? first.focus.value : null,
        path: described.property ?? null,
        message: described.message,
      },
    },
  };
};

/** The hidden-instance check, once per schema and run. */
const hiddenBySchema = new WeakMap<
  GraphQLSchema,
  WeakMap<ValidationReport, Promise<StoreRefusal | undefined>>
>();

/** An instance as a person can find it: its IRI, or "a blank node". */
const nameInstance = (instance: string): string =>
  instance === "_:" ? "a blank node" : instance;

const iris = (uris: readonly string[]) => uris.map((u) => `<${u}>`).join(" ");

/** The first row of a SELECT, and how many distinct instances it found. */
const firstHidden = async (
  store: Store,
  sparql: string,
): Promise<{ instance: string; class: string; count: number } | undefined> => {
  const result = await store.query(sparql as never);
  const rows = (result as SelectResult).termBindings;
  const [row] = rows;
  if (!row) {
    return undefined;
  }
  // Both variables are bound in every row the two queries return.
  const instance = row.instance as Term;
  return {
    instance: instance.termType === "NamedNode" ? instance.value : "_:",
    class: (row.class as Term).value,
    count: new Set(rows.map((r) => (r.instance as Term).value)).size,
  };
};

/**
 * Instances no type of the schema can serve: a node whose projected
 * classes are all abstract, or a blank node of a class that is not
 * embeddable. On a store that enforces its shapes such an instance is a
 * reason to refuse rather than to vanish from every answer.
 */
const findHidden = async (
  store: Store,
  served: ServedClasses,
): Promise<StoreRefusal | undefined> => {
  const visible = iris([...served.concrete, ...served.embeddable]);
  // An empty VALUES block has no solution, so a schema with no abstract (or
  // no concrete) class finds nothing there.
  const abstract = await firstHidden(
    store,
    `SELECT ?instance ?class WHERE {
            VALUES ?class { ${iris(served.abstract)} }
            ?instance <${RDF_TYPE}> ?class .
            FILTER NOT EXISTS { VALUES ?visible { ${visible} } ?instance <${RDF_TYPE}> ?visible }
          } ORDER BY STR(?instance) STR(?class)`,
  );
  if (abstract) {
    return {
      reason: "hidden-instances",
      message: `The store holds instances no type of the schema can serve (${abstract.count} in all): ${nameInstance(abstract.instance)} is a ${abstract.class}, which is declared abstract. Declare the class graphql:abstract false, or give the instance a concrete subclass as its type.`,
      violations: 0,
      details: {
        first: { instance: abstract.instance, class: abstract.class },
        instances: abstract.count,
      },
    };
  }
  const all = iris([
    ...served.abstract,
    ...served.concrete,
    ...served.embeddable,
  ]);
  const undeclared = await firstHidden(
    store,
    `SELECT ?instance ?class WHERE {
            VALUES ?served { ${all} }
            ?class <${RDFS_SUBCLASS_OF}>+ ?served .
            FILTER NOT EXISTS { VALUES ?known { ${all} } FILTER(sameTerm(?class, ?known)) }
            ?instance <${RDF_TYPE}> ?class .
            FILTER NOT EXISTS { VALUES ?visible { ${visible} } ?instance <${RDF_TYPE}> ?visible }
          } ORDER BY STR(?instance) STR(?class)`,
  );
  if (undeclared) {
    return {
      reason: "hidden-instances",
      message: `The store holds instances no type of the schema can serve (${undeclared.count} in all): ${nameInstance(undeclared.instance)} is a ${undeclared.class}, a subclass of a class the schema serves that its definitions do not declare. Declare the class owl:Class in the definitions, or give the instance a declared type.`,
      violations: 0,
      details: {
        first: { instance: undeclared.instance, class: undeclared.class },
        instances: undeclared.count,
      },
    };
  }
  const blank = await firstHidden(
    store,
    `SELECT ?instance ?class WHERE {
            VALUES ?class { ${iris(served.concrete)} }
            ?instance <${RDF_TYPE}> ?class .
            FILTER(isBlank(?instance))
            FILTER NOT EXISTS { VALUES ?visible { ${iris(served.embeddable)} } ?instance <${RDF_TYPE}> ?visible }
          } ORDER BY STR(?class)`,
  );
  if (blank) {
    return {
      reason: "hidden-instances",
      message: `The store holds blank nodes of ${blank.class} (${blank.count} in all), which is not embeddable, so no field can serve them. Declare the class graphql:embeddable true, or give the instances IRIs.`,
      violations: 0,
      details: {
        first: { instance: null, class: blank.class },
        instances: blank.count,
      },
    };
  }
  return undefined;
};

/**
 * Why a store's data may not be served under a schema that promises its
 * required fields non-null, or undefined when it may: the store validates
 * itself, its latest run completed with no result at sh:Violation, and it
 * holds no instance the schema would hide. Warnings and infos never
 * refuse. A server logs the message at boot and keeps serving the report;
 * a command line prints it and exits non-zero.
 */
export default async function storeRefusal(
  store: Store,
  schema: GraphQLSchema,
): Promise<StoreRefusal | undefined> {
  const run = store.validation;
  if (run === undefined) {
    return store.validationMode === "off"
      ? {
          reason: "unvalidated",
          message:
            'The store does not validate itself, so its required fields cannot be served non-null; create it with validation: "enforce".',
          violations: 0,
        }
      : {
          reason: "validating",
          message:
            "The store is reloading and has not validated its new data yet; send the operation again.",
          violations: 0,
        };
  }
  let own = byRun.get(run);
  if (!own) {
    own = { refusal: refusalOfRun(run, store) };
    byRun.set(run, own);
  }
  if (own.refusal) {
    return own.refusal;
  }
  const marker = readMarker(schema);
  if (!marker) {
    return undefined;
  }
  // One source of truth: the facts the schema promoted from must be the
  // facts the run being served enforced, whatever made them differ.
  if (marker.shapesDigest !== run.shapesDigest) {
    return {
      reason: "shapes-changed",
      message:
        "The shapes the store's latest run enforced are not the shapes this schema was promoted from; compile the schema again from the store.",
      violations: 0,
    };
  }
  let perRun = hiddenBySchema.get(schema);
  if (!perRun) {
    perRun = new WeakMap();
    hiddenBySchema.set(schema, perRun);
  }
  let hidden = perRun.get(run);
  if (!hidden) {
    hidden = findHidden(store, marker.served);
    perRun.set(run, hidden);
  }
  return hidden;
}
