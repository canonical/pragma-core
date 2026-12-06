import type { SPARQL, Store, ValidationReport } from "@canonical/ke";
import {
  createEntityLoader,
  createInverseLoader,
  createListLoader,
} from "../dataloader/index.js";
import {
  createBoundedCache,
  DEFAULT_PROCESS_CACHE_SIZE,
} from "../hardening/index.js";
import type {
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
  // previous graph filled them with is ever served again; the gate of a
  // schema that promises required fields refuses a context of an older run.
  // A lazy store (a Promise) gets request-scoped loaders: the run its
  // context will serve is not known yet.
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
      // Lazy-store gate: ABox loaders await the store at query time; TBox
      // resolvers read the frozen IR and never touch it.
      const query: QueryFn = async (q) =>
        (await Promise.resolve(store)).query(q as SPARQL<string>);
      const resolved = store instanceof Promise ? undefined : store;
      const caches =
        options.loaderCache === "process" && resolved
          ? cachesFor(resolved.validation)
          : undefined;
      return {
        entityLoader: createEntityLoader(query, mapped, caches?.entity),
        listLoader: createListLoader(query, mapped, caches?.list),
        inverseLoader: createInverseLoader(query, caches?.inverse),
        nameMap: mapped.nameMap,
        namespaces: mapped.namespaces,
        store,
        warn: options.onRuntimeWarning ?? createDefaultWarningHandler(),
        ...(resolved ? { servedRun: { run: resolved.validation } } : {}),
      };
    },
    {
      clearCache(): void {
        current = undefined;
      },
    },
  );
  return factory;
}
