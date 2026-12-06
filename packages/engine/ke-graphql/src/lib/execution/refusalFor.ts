import type { Store } from "@canonical/ke";
import {
  type DocumentNode,
  GraphQLError,
  type GraphQLSchema,
  printSchema,
  TypeInfo,
  visit,
  visitWithTypeInfo,
} from "graphql";
import storeRefusal, { type StoreRefusal } from "./storeRefusal.js";

/** The error code of an operation refused because the store does not conform. */
export const STORE_NOT_CONFORMING = "STORE_NOT_CONFORMING";

/** The root fields a refused store still answers: its report, and introspection. */
const REPORT_ROOTS = new Set([
  "validation",
  "__schema",
  "__type",
  "__typename",
]);

const printed = new WeakMap<GraphQLSchema, string>();

/** The SDL of a schema, printed once. */
const sdlOf = (schema: GraphQLSchema): string => {
  let sdl = printed.get(schema);
  if (sdl === undefined) {
    sdl = printSchema(schema);
    printed.set(schema, sdl);
  }
  return sdl;
};

/** Whether a schema promises required fields non-null (a store that enforces its shapes). */
export const isValidatedStoreSchema = (schema: GraphQLSchema): boolean =>
  (schema.extensions as { keGraphql?: { validatedStore?: boolean } }).keGraphql
    ?.validatedStore === true;

/**
 * Whether an operation reads only what a refused store still answers: its
 * root fields are the report and introspection, and it selects no field
 * made non-null by a requirement anywhere, even on an entity the report
 * names. Unused fragments and skipped selections count: the check reads the
 * document, not the execution.
 */
export const selectsOnlyTheReport = (
  schema: GraphQLSchema,
  document: DocumentNode,
): boolean => {
  const typeInfo = new TypeInfo(schema);
  let only = true;
  visit(
    document,
    visitWithTypeInfo(typeInfo, {
      Field(node) {
        const promoted = (
          typeInfo.getFieldDef()?.extensions as
            | { keGraphql?: { promoted?: boolean } }
            | undefined
        )?.keGraphql?.promoted;
        if (
          promoted === true ||
          (typeInfo.getParentType() === schema.getQueryType() &&
            !REPORT_ROOTS.has(node.name.value))
        ) {
          only = false;
        }
      },
    }),
  );
  return only;
};

/**
 * Why a store may not be served under `schema` now, or undefined: the
 * store's own refusal, else a reload that compiled the plugin's schema to a
 * different SDL than the one serving, whose promises the new data was never
 * validated against.
 */
export const refusalFor = (
  store: Store,
  schema: GraphQLSchema,
): StoreRefusal | undefined => {
  const refusal = storeRefusal(store);
  if (refusal) {
    return refusal;
  }
  const current = store.api<{ schema: GraphQLSchema }>("ke-graphql")?.schema;
  if (current && current !== schema && sdlOf(current) !== sdlOf(schema)) {
    return {
      reason: "schema-changed",
      message:
        "The store reloaded into definitions that compile to a different schema than the one serving this operation; serve the new schema to adopt them.",
      violations: 0,
    };
  }
  return undefined;
};

/** The one error a refused operation answers with. */
export const refusalError = (refusal: StoreRefusal): GraphQLError =>
  new GraphQLError(refusal.message, {
    extensions: {
      code: STORE_NOT_CONFORMING,
      reason: refusal.reason,
      violations: refusal.violations,
    },
  });
