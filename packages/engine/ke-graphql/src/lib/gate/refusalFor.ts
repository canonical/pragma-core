import type { Store, ValidationReport } from "@canonical/ke";
import {
  type DocumentNode,
  GraphQLError,
  type GraphQLSchema,
  printSchema,
  TypeInfo,
  visit,
  visitWithTypeInfo,
} from "graphql";
import type { CompilerContext } from "../shared/index.js";
import storeRefusal, { readMarker, type StoreRefusal } from "./storeRefusal.js";

/** The error code of an operation refused because the store cannot be served. */
export const STORE_NOT_CONFORMING = "STORE_NOT_CONFORMING";

/** The root fields a refused store still answers: its report, and introspection. */
const REPORT_ROOTS = new Set([
  "validation",
  "__schema",
  "__type",
  "__typename",
]);

const printed = new WeakMap<GraphQLSchema, string>();

/** The validation run each schema serves, per store (see bindSchema). */
const bindings = new WeakMap<
  GraphQLSchema,
  WeakMap<Store, { run: ValidationReport | undefined }>
>();

/** The bindings of one schema, by store. */
const bindingsOf = (schema: GraphQLSchema) => {
  let byStore = bindings.get(schema);
  if (!byStore) {
    byStore = new WeakMap();
    bindings.set(schema, byStore);
  }
  return byStore;
};

/**
 * Bind a schema to the validation run of the store it was compiled from,
 * so that over that store, without the schema plugin, it refuses a newer
 * run. A schema serves each other store from the first run it serves there,
 * and a schema compiled with no run in sight (from an artifact) likewise.
 */
export const bindSchema = (
  schema: GraphQLSchema,
  store: Store,
  run: ValidationReport | undefined,
): void => {
  if (run !== undefined) {
    bindingsOf(schema).set(store, { run });
  }
};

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
  readMarker(schema) !== undefined;

/** Whether a field definition was made non-null by a requirement. */
export const isPromotedField = (extensions: unknown): boolean =>
  (extensions as { keGraphql?: { promoted?: boolean } } | undefined)?.keGraphql
    ?.promoted === true;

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
        if (
          isPromotedField(typeInfo.getFieldDef()?.extensions) ||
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
 * Why a store may not be served under `schema` to `context` now, or
 * undefined: the store's own refusal; else a schema whose SDL differs from
 * the one the store's plugin compiled at its last reload, or (with no
 * plugin) one compiled before the store's last reload; else a run newer
 * than the one the context was made under (its caches and loaders hold the
 * old graph).
 */
export const refusalFor = async (
  store: Store,
  schema: GraphQLSchema,
  context: CompilerContext,
): Promise<StoreRefusal | undefined> => {
  // A context made before its store resolved is bound at its first use.
  context.servedRun ??= { run: store.validation };
  const refusal = await storeRefusal(store, schema);
  if (refusal) {
    return refusal;
  }
  // A schema promises what the shapes said when it was compiled. Over a
  // store with the schema plugin, which recompiles at every reload, it
  // serves while it prints the same SDL as the plugin's current schema.
  // Otherwise it serves the run it is bound to (the one it was compiled
  // under, else the first it served) and no newer one: the new data was
  // never validated against its promises.
  const current = store.api<{ schema: GraphQLSchema }>("ke-graphql")?.schema;
  if (current && current !== schema && sdlOf(current) !== sdlOf(schema)) {
    return {
      reason: "schema-changed",
      message:
        "The store's schema plugin compiled its current sources to a different schema than the one serving this operation; serve the plugin's current schema.",
      violations: 0,
    };
  }
  const byStore = bindingsOf(schema);
  const binding = byStore.get(store);
  if (!current && binding && binding.run !== store.validation) {
    return {
      reason: "schema-changed",
      message:
        "This schema was compiled before the store's last reload, and nothing shows the store's new sources compile to it; compile it again from the store.",
      violations: 0,
    };
  }
  byStore.set(store, { run: store.validation });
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
  "hidden-instances":
    "The store holds instances no type of this schema can serve, so the schema does not serve it.",
};

/**
 * The one error a refused operation answers with. Its message names no
 * data; the details (the first violation, a hidden instance, why a run
 * failed) ride in `extensions` only where the schema shows the report too
 * (not under mode "explicit", nor with `validationReport: false`).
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
