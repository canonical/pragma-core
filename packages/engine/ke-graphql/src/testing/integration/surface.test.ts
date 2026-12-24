// =============================================================================
// The package's runtime surface, pinned: a name added to or taken from the
// main entry fails here until the list below says so, which makes a change
// of the public contract a line a reviewer reads. Type exports have no
// runtime name; the type-check of every package that imports them holds
// those.
// =============================================================================

import { describe, expect, it } from "vitest";
import * as surface from "../../index.js";

describe("the package surface", () => {
  it("exports exactly these runtime names from its main entry", () => {
    expect(Object.keys(surface).sort()).toEqual([
      "ARTIFACT_VERSION",
      "CompilationError",
      "DEFAULT_MAX_QUERY_DEPTH",
      "DEFAULT_MAX_SEARCHES",
      "DEFAULT_PAGE_SIZE",
      "DEFAULT_PROCESS_CACHE_SIZE",
      "GRAPHQL_TERMS",
      "MAX_PAGE_SIZE",
      "STORE_NOT_CONFORMING",
      "adaptToRelayPayloads",
      "clampConnectionArgs",
      "compile",
      "compileFromExtraction",
      "connectionFromPage",
      "createBoundedCache",
      "createContextFactory",
      "createDepthLimitRule",
      "createPersistedManifest",
      "createSearchLimitRule",
      "deserializeExtraction",
      "emptyConnection",
      "executeLocal",
      "extractStatic",
      "fromBase64",
      "hashSources",
      "isAbsoluteIri",
      "isEntity",
      "isIncrementalResults",
      "isSafeIri",
      "maskError",
      "mergeIncremental",
      "orderClassFields",
      "paginateUriWindow",
      "serializeExtraction",
      "sha256Hex",
      "storeRefusal",
      "toBase64",
      "toConnection",
      "toFull",
      "toPrefixed",
      "unwrapEntities",
    ]);
  });
});
