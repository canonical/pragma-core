import type { SPARQL, Store } from "@canonical/ke";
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
import type { CompileOptions, ContextFactory } from "./types.js";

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
  options: CompileOptions,
): ContextFactory {
  // Process-lifetime loader caches (loaderCache "process"), bounded LRU
  // (hardening) so ID enumeration can't grow them without limit. They hold
  // one graph: the one of the store the latest context was made over. A
  // store does not change once it is made, so the store itself names its
  // graph. One schema may serve several stores: a context over another
  // store gets new caches, so nothing one store's graph filled them with is
  // served for another. A lazy store (a Promise) gets request-scoped
  // loaders: the store its context will serve is not known yet.
  const cacheSize = options.processCacheSize ?? DEFAULT_PROCESS_CACHE_SIZE;
  const createCaches = () => ({
    entity: createBoundedCache<string, Promise<EntityValue | null>>(cacheSize),
    list: createBoundedCache<string, Promise<string[]>>(cacheSize),
    inverse: createBoundedCache<string, Promise<string[]>>(cacheSize),
  });
  let current:
    | {
        store: Store;
        caches: ReturnType<typeof createCaches>;
      }
    | undefined;
  const cachesFor = (store: Store) => {
    if (current === undefined || current.store !== store) {
      current = { store, caches: createCaches() };
    }
    return current.caches;
  };

  const factory: ContextFactory = Object.assign(
    (store: Store | Promise<Store>) => {
      const resolved = store instanceof Promise ? undefined : store;
      const caches =
        options.loaderCache === "process" && resolved
          ? cachesFor(resolved)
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
      };
      // Lazy-store gate: ABox loaders await the store at query time, and so
      // do `OntologyClass.label` and a class's whole `_meta`; the other fields
      // that describe the ontology read the frozen IR and never touch it.
      const query: QueryFn = async (q) =>
        (await Promise.resolve(store)).query(q as SPARQL<string>);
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
