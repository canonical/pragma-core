import type { Store } from "@canonical/ke";
import {
  type DocumentNode,
  type GraphQLCompositeType,
  GraphQLError,
  type GraphQLSchema,
  TypeInfo,
  visit,
  visitWithTypeInfo,
} from "graphql";
import type { CompilerContext } from "../shared/index.js";
import storeRefusal, { type StoreRefusal } from "./storeRefusal.js";

/** The error code of an operation refused because the store cannot be served. */
export const STORE_NOT_CONFORMING = "STORE_NOT_CONFORMING";

/**
 * The root fields a refused store still answers: its report, introspection,
 * and the ontology roots, which read the definitions compiled into the
 * schema (their classes' instances are gated: see GATED_FIELDS).
 */
export const UNGATED_ROOTS: ReadonlySet<string> = new Set([
  "validation",
  "__schema",
  "__type",
  "__typename",
  "ontologies",
  "ontology",
  "ontologyClass",
  "ontologyProperty",
]);

/**
 * The fields below the root that read the store, as `Type.field`: a class's
 * instances. (Its `instanceCount` is a count the compile froze into the
 * schema; it never reads the store.)
 */
export const GATED_FIELDS: ReadonlySet<string> = new Set([
  "OntologyClass.instances",
]);

/** What the compiler records on a schema's extensions for its gate. */
export interface GateMarker {
  /** The report, and so a refusal's details, may be shown to a client. */
  exposeReport: boolean;
}

/** The gate marker of a schema, when the compiler made it. */
const readMarker = (schema: GraphQLSchema): GateMarker | undefined =>
  (schema.extensions as { keGraphql?: GateMarker }).keGraphql;

/**
 * Whether an operation reads the store's data, which a refused store does
 * not serve: a root field other than the report, introspection and the
 * ontology roots, or a class's instances. Unused fragments and skipped
 * selections count: the check reads the document, not the execution.
 */
export const readsStoreData = (
  schema: GraphQLSchema,
  document: DocumentNode,
): boolean => {
  const typeInfo = new TypeInfo(schema);
  let reads = false;
  visit(
    document,
    visitWithTypeInfo(typeInfo, {
      Field(node) {
        // The document is valid, so every field has a parent type.
        const parent = typeInfo.getParentType() as GraphQLCompositeType;
        if (
          (parent === schema.getQueryType() &&
            !UNGATED_ROOTS.has(node.name.value)) ||
          GATED_FIELDS.has(`${parent.name}.${node.name.value}`)
        ) {
          reads = true;
        }
      },
    }),
  );
  return reads;
};

/**
 * Why a store may not be served to `context` now, or undefined: the
 * store's own refusal (only a store that enforces its shapes has one);
 * else, on such a store, a run newer than the one the context was made
 * under, since its caches and loaders hold the old graph.
 */
export const refusalFor = (
  store: Store,
  context: CompilerContext,
): StoreRefusal | undefined => {
  // A context made before its store resolved is bound at its first use.
  context.servedRun ??= { run: store.validation };
  const refusal = storeRefusal(store);
  if (refusal || store.validationMode !== "enforce") {
    return refusal;
  }
  if (context.servedRun.run !== store.validation) {
    return {
      reason: "reloaded",
      message:
        "The store reloaded after this operation began, so its answer could mix two graphs; send the operation again.",
      violations: 0,
    };
  }
  return undefined;
};

/** The message a client reads, which names no data. */
const CLIENT_MESSAGES: Partial<Record<StoreRefusal["reason"], string>> = {
  violations:
    "The store does not conform to its shapes, so this schema does not serve it; query `validation` for the report.",
  failed:
    "The store could not validate its data, so this schema does not serve it; query `validation` for the report.",
};

/**
 * The one error a refused operation answers with. Its message names no
 * data; the details (the first violation, why a run failed) ride in
 * `extensions` only where the schema shows the report too (not under mode
 * "explicit", nor with `validationReport: false`).
 */
export const refusalError = (
  refusal: StoreRefusal,
  schema?: GraphQLSchema,
): GraphQLError =>
  new GraphQLError(CLIENT_MESSAGES[refusal.reason] ?? refusal.message, {
    extensions: {
      code: STORE_NOT_CONFORMING,
      reason: refusal.reason,
      violations: refusal.violations,
      ...(schema && readMarker(schema)?.exposeReport ? refusal.details : {}),
    },
  });
