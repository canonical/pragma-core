import type { SPARQL, Store, ValidationReport } from "@canonical/ke";
import {
  createEntityLoader,
  createInverseLoader,
  createListLoader,
} from "../dataloader/index.js";
import { refusalError, storeRefusal } from "../gate/index.js";
import {
  createBoundedCache,
  DEFAULT_PROCESS_CACHE_SIZE,
} from "../hardening/index.js";
import type {
  CompilerContext,
  EntityValue,
  MappedIR,
  QueryFn,
  RuntimeWarningHandler,
} from "../shared/index.js";
import type { ContextFactory, SchemaPluginOptions } from "./types.js";

/**
 * Create the default runtime-warning handler: logs each distinct
 * (property, value) coercion failure to the console exactly once.
 *
 * @note Impure — the returned handler writes to the console and tracks the
 * warnings it has already reported.
 */
const createDefaultWarningHandler = (): RuntimeWarningHandler => {
  const seen = new Set<string>();
  return (warning) => {
    const key = `${warning.property} ${warning.value}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    console.warn(
      `[ke-graphql] cannot coerce "${warning.value}" on ${warning.property}: ${warning.reason}`,
    );
  };
};

/** The refusal a loader raises when the store reloaded under its context. */
const reloadedError = () =>
  refusalError({
    reason: "reloaded",
    message:
      "The store reloaded after this operation began, so its answer could mix two graphs; send the operation again.",
    violations: 0,
  });

/**
 * Create the CompilerContext factory for a compiled MappedIR: each call
 * produces a context with fresh DataLoaders ("request" mode) or loaders
 * sharing process-lifetime caches ("process" mode), plus clearCache() to
 * drop the shared caches.
 *
 * @note Impure — the produced contexts execute SPARQL queries against the
 * store at resolve time, and clearCache() mutates the shared caches.
 */
export default function createContextFactory(
  mapped: MappedIR,
  options: SchemaPluginOptions,
): ContextFactory {
  // Process-lifetime loader caches (loaderCache "process"), bounded LRU
  // (hardening) so ID enumeration can't grow them without limit. They hold
  // one graph: the one of the store's current validation run. A context
  // made over a store with a newer run gets new caches, so nothing a
  // previous graph filled them with is ever served again; over a store that
  // enforces its shapes, the gate refuses a context of an older run. A lazy
  // store (a Promise) gets request-scoped loaders: the run its context will
  // serve is not known yet.
  const cacheSize = options.processCacheSize ?? DEFAULT_PROCESS_CACHE_SIZE;
  const createCaches = () => ({
    entity: createBoundedCache<string, Promise<EntityValue | null>>(cacheSize),
    list: createBoundedCache<string, Promise<string[]>>(cacheSize),
    inverse: createBoundedCache<string, Promise<string[]>>(cacheSize),
  });
  let current:
    | {
        run: ValidationReport | undefined;
        caches: ReturnType<typeof createCaches>;
      }
    | undefined;
  const cachesFor = (run: ValidationReport | undefined) => {
    if (current === undefined || current.run !== run) {
      current = { run, caches: createCaches() };
    }
    return current.caches;
  };

  const factory: ContextFactory = Object.assign(
    (store: Store | Promise<Store>) => {
      const resolved = store instanceof Promise ? undefined : store;
      const caches =
        options.loaderCache === "process" && resolved
          ? cachesFor(resolved.validation)
          : undefined;
      const context: CompilerContext = {
        // Replaced below: the loaders need the context they serve.
        entityLoader: undefined as never,
        listLoader: undefined as never,
        inverseLoader: undefined as never,
        nameMap: mapped.nameMap,
        namespaces: mapped.namespaces,
        store,
        warn: options.onRuntimeWarning ?? createDefaultWarningHandler(),
        ...(resolved ? { servedRun: { run: resolved.validation } } : {}),
      };
      // Lazy-store gate: ABox loaders await the store at query time; TBox
      // resolvers read the frozen IR and never touch it. Over a store that
      // enforces its shapes, every answer the store gives is checked to come
      // from the graph the context serves: a reload swapped in between
      // refuses instead of mixing two graphs into one answer.
      const query: QueryFn = async (q) => {
        const live = await Promise.resolve(store);
        const result = await live.query(q as SPARQL<string>);
        if (live.validationMode === "enforce") {
          context.servedRun ??= { run: live.validation };
          if (live.validation !== context.servedRun.run) {
            throw reloadedError();
          }
        }
        return result;
      };
      // A store that enforces its shapes and cannot be served withholds its
      // data in one place: an entity still loads (its IRI and typename
      // identify a result's subject) but its triples refuse every read, and
      // the list and inverse loaders, which only find more entities, refuse.
      const sealedBy = async () => {
        const refusal = storeRefusal(await Promise.resolve(store));
        return refusal ? refusalError(refusal) : undefined;
      };
      const gated: QueryFn = async (q) => {
        const sealed = await sealedBy();
        if (sealed) {
          throw sealed;
        }
        return query(q);
      };
      context.entityLoader = createEntityLoader(
        query,
        mapped,
        caches?.entity,
        sealedBy,
      );
      context.listLoader = createListLoader(gated, mapped, caches?.list);
      context.inverseLoader = createInverseLoader(gated, caches?.inverse);
      return context;
    },
    {
      clearCache(): void {
        current = undefined;
      },
    },
  );
  return factory;
}
