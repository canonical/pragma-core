# Architecture — `@canonical/ke-graphql`

The README is the narrative introduction and `docs/api.md` is the export-by-export reference; this document explains *how the package is built and why*.

## 1. What it is

`@canonical/ke-graphql` is a **compiler**, not middleware. It reads an OWL/RDFS ontology (the TBox) plus its instance data (the ABox) from a [`@canonical/ke`](../../ke) triple store and emits an executable `GraphQLSchema` with resolvers. The mapping is not mechanical: a class with no instances should become an interface, an `owl:inverseOf` pair should produce one field per side rather than four, a blank-node-only class can't have a global ID. Faithful translation takes semantic analysis, so the package is structured like a compiler — passes over a typed intermediate representation, diagnostics with stable codes that never abort on the first problem, and deterministic output you can snapshot.

```
ke store ──► [ 7 passes ] ──► GraphQLSchema + resolvers ──► (local execution | /http handler)
                  │
                  └─ typed IRs: RawExtraction → OntologyIR → MappedIR → SchemaPlan
```

## 2. The seven passes

Each pass is a pure function from one IR to the next (Pass 1 is the only one that touches the store). The pipeline lives in `src/lib/compiler/`.

| Pass | File | In → Out | Responsibility |
|---|---|---|---|
| 1 Extract | `extract.ts` | store → `RawExtraction` | 17 SPARQL queries and one shape description: **2 about the definitions graph** (whether the store has one, and, when it does, the definitions stated outside it, each named with `V021`),  **9 TBox** (classes, properties, inverses, functionals, custom datatypes and union datatypes, named + anonymous unions, every `graphql:`-namespace assertion — deduplicated, sorted, both value kinds with their kind, mode-independent so one extraction serves any mode) and **6 ABox probes** (instance counts, self-reference, functional violations, undeclared predicates, annotation assertions, blank-node nesting depth). Three are conditional — the stray-definition query needs a definitions graph, the functional-violation probe needs a declared `owl:FunctionalProperty`, the annotation probe a declared annotation property. The file's `Q1…Q12` markers number the extraction *steps*, not the queries (`Q6`, namespace discovery, runs in code and issues none — registered prefixes first, then serial synthetics, with `graphql:prefix` declarations only *recorded* here and bound in Pass 2 where the mode is known; `Q5` and `Q8` issue two each). `Q7` issues no SPARQL: it asks the store to describe its SHACL shapes (`describeShapes()`, the validator's own reader) and keeps one row per plain property shape on a class target, with its violation-severity facts and its hints (`readShapeDescription.ts`). All store access happens here so passes 2–7 stay pure. |
| 2 Build | `build.ts` | `RawExtraction` → `OntologyIR` | resolves the `graphql:` annotation overlay first (`annotations.ts` — the A-band diagnostics; skipped under `mode: "auto"`, A006), then subClassOf closure, abstract/embeddable detection (config > annotation > instance-stats heuristic), per-class cardinality by precedence (custom > `graphql:singular` > `owl:FunctionalProperty` > `owl:cardinality` > SHACL `sh:maxCount` at violation severity > kind default), annotation inverse pairs joining `owl:inverseOf`, range resolution. The overlay rides the IR as `OntologyIR.graphql`. |
| 3 Validate | `validate.ts` | `OntologyIR` → `OntologyIR` (+ diagnostics) | the V-series diagnostics (blank-node-only class, domainless property, asymmetric inverse, boolean-as-string, SHACL specifics, abstract-with-instances `V015`, supertype flattening `V016`). Never mutates the IR; never aborts. |
| 4 Map | `map.ts` | `OntologyIR` → `MappedIR` | GraphQL naming rules (`graphql:name` joins the custom-name channel), collision auto-resolution (namespace prefixing), the `mode: "explicit"` expose allowlist (`A007`/`A008`), `graphql:nonNull` OR-merge, synthetic inverse field synthesis, the bidirectional name map. |
| 5 Emit | `emit.ts` | `MappedIR` → `SchemaPlan` | a field plan + resolver per field (one of the eight resolver templates), because graphql-js type objects are immutable once constructed. |
| 6 WireRelay | `wireRelay.ts` | `SchemaPlan` → `SchemaPlan` | the `Node` interface (`uri` + `_meta`) on types *and* qualifying interfaces, `_meta` alone on embeddables, cursor connections, the `node(id:)` and per-type `<type>(uri:)` / listing root fields. |
| 7 Compose | `compose.ts` | `SchemaPlan` → `GraphQLSchema` | the single construction point: builds every graphql-js type once, attaches the TBox schema and consumer extensions, runs `validateSchema`, prints the SDL. |

`runPasses.ts` threads 2→7; `compile.ts` runs `extract` then `runPasses`. Splitting construction (Pass 5/6 plan, Pass 7 build) is deliberate — graphql-js objects can't be mutated after creation, so the plan accumulates intent and compose realizes it in one shot.

## 3. The typed IRs

The intermediate representations are exported public contracts (like Prisma's DMMF), not internals — tooling can consume them.

- **`RawExtraction`** — the serializable result of Pass 1 (every extraction query). It is the artifact boundary (see the performance model below).
- **`OntologyIR`** — the typed ontology: `ClassNode` (ancestors, subclasses, `isAbstract`, `embeddable`) and `PropertyNode` (kind, domains, resolved `RangeSpec`, per-class `ShapeSpec`: cardinality, value constraints and hints, read through `resolveShapeSpec` as the conjunction over a class and its ancestors).
- **`MappedIR`** — GraphQL-shaped: `MappedType`/`MappedInterface`/`MappedField`, the `NameMap`, the namespace inventory.
- **`SchemaPlan`** — field configs + resolvers awaiting construction.

## 4. The OWL → GraphQL model

- **Naming.** Field names strip a leading `has`/`is`; list fields are pluralized (the pluralizer knows the irregulars). Root lookup and listing names camelize the type name, lower-casing a leading run of capitals as one word (`SKU → sku`, `HTTPServer → httpServer`), and a listing always differs from its lookup: a name ending in `s` takes `es` (`status → statuses`), where a property name ending in `s` is read as already plural. Illegal class local names are sanitized (`M002`); a Turtle namespace prefix is sanitized into a legal camel-joined component (`ds-global` → `dsGlobal`) before it is composed into any name. TYPE-name collisions are auto-resolved by namespace prefixing (`M004`) or, if unresolvable, reported as `M001` naming both class IRIs — the later class is dropped, not silently overwritten. FIELD names are never silently renamed: the compiler owns exactly `uri` and `_meta`, and a property claiming one is dropped with an error-severity `M005` naming the IRI and both remedies (a `mappings` rename, or `prefixing: "all"` to namespace-prefix every field at once). For an abstract class the protected set follows the INTERFACE's structural surface — `_meta` alone when every concrete implementor is embeddable, `uri` + `_meta` otherwise — the same shared predicate Pass 5 stores as `embeddableOnly`. A duplicate field name drops the second property with `M001` naming both IRIs; root query fields are equally single-occupancy (`W001`). The reason is the merge in Pass 6: `new Map([...structural, ...generated])` keeps a duplicate key's first POSITION but its last VALUE, so a same-named ontology field would replace the structural `uri` and break the `Node` interface at `validateSchema` — with no diagnostic pointing at the cause.
- **Annotation-driven binding.** The `graphql:` vocabulary (seventeen terms, one namespace constant) declares projection intent on the ontology terms themselves: names, cardinality, non-null promotion, abstract/embeddable shape, declared inverse pairs, descriptive sources, slot sources, namespace prefixes, the `mode: "explicit"` allowlist, and search-index membership (IR capture only). Extraction captures every assertion verbatim; the head of Pass 2 validates them into one typed overlay (`OntologyIR.graphql`) that every consumption site reads as `config ?? overlay ?? heuristic`. Conflicts are never tiebroken (`A001`, fatal); the consumer config survives, deprecated, and wins per key with `A005` — the only workspace-local layer the merged default graph leaves. Under `mode: "auto"` the resolver never runs: broken annotations still compile there, which is the mode's escape-hatch value (`A006`).
- **Cardinality.** A property is singular when a custom mapping says so, else `graphql:singular`, else if `owl:FunctionalProperty`, else the smallest SHACL `sh:maxCount` at violation severity over the class and its ancestors (1 → singular, more → list; no maximum leaves the default), else the kind default (datatype → singular, object → list). List items are always non-null (`[T!]!`).
- **Embeddable types.** A class whose instances are exclusively blank nodes has no IRI, so no cursor and no standalone resolution. It is emitted without `Node` and without `uri`, as a plain `[T!]!` list, and resolved inline from the parent's own triples — fetched in the parent's CONSTRUCT closure (a per-blank follow-up query is invalid SPARQL: blank-node labels are existential and not stable across result sets). It DOES carry `_meta`: self-description is a fact about the class, not about identity, and without it a class with zero properties of its own would emit a fieldless type and fail `validateSchema` with `C003`.
- **Interfaces & abstract classes.** A class with subclasses and *no direct instances* is abstract → an `interface`. If all of its concrete implementors are non-embeddable it implements `Node`, so a fragment written against the interface is Relay-refetchable. A class that is concrete *and* has subclasses stays a concrete type and earns `V016` (its supertype-typed fields flatten polymorphism); the interface-plus-companion alternative is a deferred option.
- **Inverse pairs.** `owl:inverseOf` produces one field per side, never the four-way duplication. At resolution each side takes the **union of forward and reverse assertions**, so data asserted in either direction answers identically from both ends. Synthetic inverses (a reverse field with no declared partner) are minted in Pass 4.
- **Identity.** One currency: the absolute IRI. `EntityValue.uri`, `Node.uri` (`ID!`), the `node(id:)` argument, the loader keys, the SPARQL terms, the listing windows, and the base64 cursors derived from them are all the same string, so an `after:` cursor cannot quietly fail to match. `node(id:)` admits an id only if it parses as an RFC 3986 absolute IRI (`hardening/isAbsoluteIri.ts`) — no prefix map is consulted, so the same id resolves identically no matter which prefixes a consumer registered. The prefixed form survives in exactly two places: the singular `<type>(uri:)` lookup ARGUMENT (still `String!`, expanded by `toFull` — promoting it to `ID!` would reject every client query declaring `$uri: String!`; after expansion the value passes the same absolute-IRI admission gate as `node(id:)`, so junk input resolves to null instead of poisoning the loader batch), and `toPrefixed`, a display helper no identity-bearing path may call — its one internal caller is the `_meta.curie` resolver, which renders a string nothing reads back.
- **Self-description.** EVERY generated type carries `_meta: EntityMeta!`, exposing the class definition and per-field `ClassProperty` metadata (name/required/singular/inherited, and the shapes' label, description, order, group, default value and limits) read from the frozen IR — plus the generic descriptive fields `title`/`label`/`comment`/`definition`, each with a `lang: String = "en"` argument, and `curie`, the display form of `uri`. `ClassProperty.name` is the string `_meta.field(name:)` accepts, taken from the same `MappedType.fields` map that lookup reads, so `fields { name }` round-trips; it is class-scoped because per-class cardinality decides pluralization. Keeping them behind `_meta` leaves the entire data surface (every field name but `uri` and `_meta`) to the ontology. `title` is TOTAL by construction — label, else any-tag literal, else the IRI local name, else the IRI, else the GraphQL type name for an IRI-less embedded value — so a generic lens always has something to render. Each field resolves through a predicate chain computed ONCE per type at build time, never per node.

  `label`/`comment`/`definition` match the requested tag EXACTLY (`en` never matches `en-GB`), then fall back to UNTAGGED literals. That untagged tier is **load-bearing**: every literal in this corpus is untagged, so an exact-tag-only rule would null the whole thing out. An untagged plain literal asserts "no language stated", which is not the claim "stated in another language". `resolver/descriptive.ts` carries the same note in its header.

  A class may override its descriptive sources in the ontology: `graphql:titleFrom` / `labelFrom` / `commentFrom` / `definitionFrom` name the predicate that HEADS the field's chain — ahead of the canonical tier, because the override must beat `rdfs:label` or it is useless exactly when both exist — with nearest-ancestor inheritance, so annotating a root class covers its tree. Absence on an instance still falls through the fixed tiers (`title` stays total); unannotated, the `title` chain IS the `label` chain, byte-identically.

### Provenance header

Pass 7 prepends seven `#` comment lines to the printed SDL, in the key set and order the schema contract fixes (required block first, extra keys after), so canonical SDLs from independent providers of the same contract diff line-for-line:

```
# ke-graphql · canonical SDL
# graphql-schema-spec: 1
# provider: unknown
# mode: annotated
# validated-store: false
# revision: 0
# prefixing: none
```

`graphql-schema-spec` is the contract version this SDL targets. `provider` and `revision` are pure consumer-supplied provenance. `mode` (`auto` | `annotated` | `explicit`) names the projection mode that shaped this emission — the same ontology emits differently per mode (auto ignores the `graphql:` annotations, explicit projects only the expose allowlist), so an SDL that omitted it could not be conformance-checked against its source ontology. `validated-store` is constant `false`: this compiler never promotes a field to non-null from store validation — only `graphql:nonNull` and the explicit `nonNullOverrides` list widen nullability. `prefixing` is stamped for the same reason as `mode`: a different prefixing policy yields different field names.

The header is skipped on the `skipValidation` artifact-boot path, where `sdl` stays `""` by contract.

## 5. Runtime model

- **Resolution & DataLoader.** A `CompilerContext` carries three batched loaders — entity (one CONSTRUCT with a `VALUES` clause + blank-node closure), list (one SELECT per class, name-sorted), inverse (one SELECT over reverse assertions). The eight resolver templates in `resolver/templates.ts` read the parent `EntityValue`'s `TripleSet` and dispatch to these loaders.
- **Lazy store.** The context accepts `Store | Promise<Store>`; ABox loaders `await` it at query time, and so do a class's `label` and its whole `_meta` (see "Store-free TBox structure" below); the other fields that describe the ontology never touch it. This lets the schema be ready before the store finishes loading.
- **Local execution.** `executeLocal` runs an operation in-process (SSR, tests, scripts) — `graphql()` for plain documents, `experimentalExecuteIncrementally` when the schema or document involves `@defer`/`@stream`. Path B (`extractStatic`) runs a fixed query set for fully static deployments.
- **Incremental delivery.** `graphql@17.1.0`; the `incremental` compile option adds `@defer`/`@stream`; `adaptToRelayPayloads` translates v17's 2023 payload format to Relay's legacy `path`/`label`/`is_final` shape, as plain data, and gives each deferred fragment one payload with all the data delivered so far at its path, since graphql sends a field once and Relay reads each payload on its own; the HTTP handler masks the errors of a stream first, then translates it. A drain-and-merge fallback (`mergeIncremental`) means a format break can cost streaming, never correctness.

## 6. Package boundary

The root export is **schema + resolvers + local execution only** (`graphql` + `dataloader`). The fetch handler and GraphiQL live behind the **`@canonical/ke-graphql/http`** subpath (`createGraphQLHandler`, `graphiqlHtml`), mirroring `@canonical/ke/http`, so SSR/static/test consumers load no HTTP code. The handler is a plain `(Request) => Promise<Response>` — GraphQL-over-HTTP, CORS, persisted queries, multipart incremental — composing like any fetch handler.

## 7. Performance model

- **Extraction artifact** (DMMF pattern). `serializeExtraction` writes Pass 1 to JSON with an FNV-1a `sourcesHash` and the options that shape the schema (`SchemaOptions`), each with the value the compile used. `compileFromExtraction` boots the schema from it without touching the store (~9 ms vs ~54 ms live): it reads those options from the artifact, applies no default and takes run-time ones only, so a boot gives the schema that was built. `extensions` hold functions, which are not serialized: the artifact holds what they defined as SDL prints it, the fields they added and the types they brought, every boot passes them, and a boot whose extensions define another field or type, or the same one differently, is refused. What an SDL does not say is not compared: their resolvers and other functions, and the value behind an enum member. It builds whatever artifact it is given and never reads the hash: the caller compares `sourcesHash` with `hashSources` of the sources it loads, and calls `compile(store)` itself on a mismatch.
- **Store-free TBox structure.** A class's labels are the exception: `OntologyClass.label`, a class's `_meta.title`/`label` and the `category` slot read the class's `rdfs:label` literals in every language from the store, for every class of a request in one query, kept per context, since the IR keeps one label per class. The labels are loaded before a class's `_meta` resolves, so on a lazy boot `OntologyClass.label` and the whole `_meta` of a class wait for the store, whichever field of `_meta` is asked. The other Ontology/Class/Property resolvers read the frozen IR — `instanceCount` included, since it is a Pass 1 statistic — and answer with no query to the store (~0.13 ms). `OntologyClass.instances` is the one reflective field that still needs a live store: it returns entities, so it goes through the ordinary loaders. The same holds for `search`, which asks the store for its ranked matches and loads them, and for a description's `mentions`, which loads the nodes its links name.
- **Slice-before-hydrate.** Every connection — root *and* nested — paginates the URI window first and hydrates only the page (24 entities, not 250).
- **Loader caches.** `loaderCache: "request"` (default, per-request isolation) or `"process"` (shared across requests; sound because a store does not change once it is made; a context made over a promise of a store has caches of its own). Process caches are bounded LRUs (`processCacheSize`).

The ladder: a warm process answers in microseconds; an artifact boot is ~80 ms per cold container; Cloudflare Workers (WASM precompiled, TTL in the bundle as text) cold-start in tens of ms; persisted queries behind a CDN make responses pure functions of *(hash, variables)*; `extractStatic` removes the runtime entirely.

## 8. Hardening

The `src/lib/hardening/` domain is the production-safety posture in one named place — tunable, exported, never magic numbers in a resolver:

- `isSafeIri` — drops IRIs that would break out of a SPARQL `IRIREF`, so a crafted `node(id:)` resolves to null, not injected SPARQL (ke queries are read-only, but the guard closes cross-graph disclosure and cost amplification).
- `clampConnectionArgs` (+ `DEFAULT_PAGE_SIZE`/`MAX_PAGE_SIZE`) — no connection is unbounded and no client can demand an oversized page; applied at both pagination choke points.
- `serializeSparqlString` — writes a client's text (a search text, a language) into SPARQL as a string literal that reads back as exactly that text, never as syntax.
- `createDepthLimitRule` (+ `DEFAULT_MAX_QUERY_DEPTH`) — bounds the recursion cyclic types allow.
- `createSearchLimitRule` (+ `DEFAULT_MAX_SEARCHES`) — bounds how many `search` selections one operation makes, since each reads every instance's label and description.
- `createBoundedCache` (+ `DEFAULT_PROCESS_CACHE_SIZE`) — the bounded LRU behind `"process"` mode.
- `maskError` — replaces internal/unexpected error messages with a generic one in production; deliberate validation/argument errors pass through.

The HTTP handler also defaults introspection and field-suggestions off in production (`process.env.NODE_ENV`, or always-on hardening where `process` is absent, e.g. Workers).

## 9. Diagnostics

The compiler collects problems instead of aborting mid-pipeline (the `tsc` model): every pass runs to completion and contributes its diagnostics. Codes are stable: `E001` (extraction), `A001–A008` (`graphql:` annotation resolution and projection modes — conflicts, targets, and values `A001–A003` are errors; recognition/shadowing `A004–A005` warnings; the mode notes `A006`/`A007` infos and the explicit-mode field omission `A008` a warning), `B001–B004` (build references), `V001–V020` (data/ontology validation and shapes), `M001–M006` (naming), `X002–X003` (union emission), `W001` (Relay wiring), `C001–C003` (composition). **Any error-severity diagnostic refuses the compile** — `compile()` throws `CompilationError` carrying the full diagnostic list. The rationale: an error diagnostic means the schema is missing something the ontology declared (a dropped field, an unregistered class, a failed extraction query), and a schema minus silently dropped fields must never be served — a boot dies loudly instead. Warnings and infos surface in `result.diagnostics` while the schema builds; the consumer chooses its policy for those.

## 10. Delivery

This package is being landed as a stack of focused PRs, decomposed in dependency order so each builds on the last.
