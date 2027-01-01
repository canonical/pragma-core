# API reference — `@canonical/ke-graphql`

Three entry points:

- **`@canonical/ke-graphql`** — compiler, schema, resolvers, local execution (no HTTP).
- **`@canonical/ke-graphql/http`** — the fetch handler and GraphiQL.
- **`@canonical/ke-graphql/naming`** — the naming rules (`camelize`, `pluralize`, `pluralizeSingular`, `stripVerbPrefix`), for a tool that derives a field name to find it in a compiled schema. Pure string functions: loading them loads neither the compiler nor a store.

Exhaustive types ship in the `.d.ts`; this document is the callable surface grouped by domain. See `docs/architecture.md` for the design and rationale.

---

## Compiler

### `compile(source, options?)`
```ts
compile(source: CompileSource, options?: CompileOptions): Promise<CompilerResult>
```
Run the full pipeline against a store. `CompileSource` is `Pick<Store, "query" | "describeShapes" | "prefixes">`: a ke `Store` satisfies it. Pass 1 executes SPARQL through `source.query` and reads the SHACL shapes through `source.describeShapes()` — the knowledge engine is the one reader of SHACL. Throws `CompilationError` whenever the compile produces any error-severity diagnostic; warnings and infos surface in `result.diagnostics`.

### `compileFromExtraction(artifact, options?, { assumeValid? }?)`
```ts
compileFromExtraction(artifact: string | SerializedExtraction, options?: RuntimeOptions & { [Field in keyof SchemaOptions]?: never }, opts?: { assumeValid?: boolean }): CompilerResult
```
Boot the schema from a precomputed extraction **without touching the store** (passes 2–7 only). The options that shape the schema are read from the artifact, so the boot gives the schema that was built. `options` takes the run-time ones: the compiler refuses a schema option, in a variable as in a literal, and one passed from untyped code is ignored. The artifact cannot hold `extensions`, only what they defined, as SDL prints it: each field they added to a type of the schema and each type they brought. Pass them at every boot. A boot whose extensions define nothing when the artifact holds definitions, or define another field or type than it holds, or the same one with another text (another type, argument, member, description or deprecation), or the fields of a type in another order, throws an `Error` that lists each difference on lines of its own. What an SDL does not say is not compared: the resolver of a field, the other functions of a type (`resolveType`, `isTypeOf`, a scalar's `serialize` and `parseValue`), and the value behind the name of an enum member. A boot that passes the same definitions with other functions is not refused. `assumeValid` (default `true`) also skips `validateSchema`/SDL printing. Pair with `hashSources` to check freshness.

### `createContextFactory(mapped, options)`
```ts
createContextFactory(mapped: MappedIR, options: CompileOptions): ContextFactory
```
Build the per-request `CompilerContext` factory (fresh DataLoaders, or shared `"process"` caches). `factory(store)` → context; `factory.clearCache()` drops shared caches. Usually obtained as `result.createContext`.

### `CompilationError`
Thrown by `compile` when the compile produces any error-severity diagnostic (or composition yields no schema). Carries `.diagnostics: Diagnostic[]` — the full list, not only the fatal ones.

Any error-severity diagnostic refuses the compile: a schema minus silently dropped fields must never be served, so a boot dies loudly instead. Warnings and infos surface in `result.diagnostics` while the schema builds, and the consumer picks its policy for those. `DiagnosticCode` is stable and append-only: `E001`, `A001–A008`, `B001–B005`, `V001–V020`, **`M001–M006`**, `X002–X003`, `W001`, `C001–C003`. The annotation band is the `graphql:` vocabulary's: `A001` conflicting values, never tiebroken (error), `A002` a foreign or unknown target (error), `A003` a malformed value (error), `A004` an unrecognized term or inapplicable target, ignored, `A005` a consumer config key shadowing an annotation — config wins, `A006` `mode: "auto"` noting present-but-unconsulted assertions (info), `A007` the `mode: "explicit"` dropped-class aggregate (info), `A008` a field omitted because its range class is unexposed. `B005` closes the build band: two namespaces resolving to one prefix with no declaration in play — an **error** naming the registration remedy, because that collision needs no annotation to construct and an `A001` there would send an operator hunting for assertions that do not exist. It was a warning until the 2026-08-30 ruling escalated it, and the escalation is load-bearing: `NamespaceInfo` is keyed by prefix, so a surviving warning meant one claimant silently overwrote the other, `ontologies` omitted it, and `toFull()` resolved the shared prefix to whichever won. Treat it as fatal — the compile refuses, and the remedy is one line of `StoreConfig.prefixes`. The naming band reads: `M001` duplicate type or field name (the later claimant is dropped, error), `M002` illegal class local name sanitized, `M003` mapping references nothing, `M004` type-name collision auto-resolved by namespace prefixing, `M005` property claims a structural field name — `uri` or `_meta` — and is dropped (error), `M006` one union name minted with two different member sets (the later definition is dropped, error). `W001` is the Relay-wiring band: two root query fields claiming one name (the later field is dropped, error). `M001`/`M005` name the offending IRIs and the remedies; none of them ever renames anything silently. See the README's diagnostics table for the full list.

### `orderClassFields(ir, node)`
```ts
orderClassFields(ir: OntologyIR, node: ClassNode): string[]
```
A class's property IRIs in the order `_meta.fields` lists them: grouped fields first, by the group's `sh:order` (unordered groups after ordered ones) then its IRI; then the field's `sh:order`; then the property's local name, then its IRI. Annotation properties are left out. Pure.

### Shapes and the validation report

The shapes band of `DiagnosticCode`: `V010` a field omitted by `sh:maxCount 0`, `V011` an `sh:or` read most permissively, `V012` `sh:in` values served as `ClassProperty.oneOf`, `V017` a minimum above a maximum over a class and its ancestors (error), `V018` an `sh:datatype` that neither derives from the range nor is a base of it, custom datatypes followed through `owl:onDatatype`, or a datatype on object values (error; `rdf:langString` against `xsd:string` is a warning), `V019` an `sh:class` on literal values (error) or unrelated to the range by subclassing (warning), `V020` an `sh:class` narrowing the field's type cannot express (info). Only active, unconditional constraints at `sh:Violation` severity decide a type, a cardinality or `ClassProperty.required`; a warning or an info contributes hints only.

Every schema carries `Query.validation: ValidationReport` and `EntityMeta.violations(severity:): [ValidationResult!]`. Both read the store's own recorded run (`store.validation`, written by ke when the store is created with `validation: "report"`) and are null when the store does not validate itself. `validationReport: false` leaves both out of the schema. A shape the engine cannot read refuses the compile (`E001`). `ValidationReport` has `error` (why the run could not complete; withheld under `mode: "explicit"`), `violationFree` (no result at `sh:Violation`; null under `mode: "explicit"` when results are hidden), `conforms` (SHACL's verdict, false on any warning under SHACL 1.2), `profile`, `resultCount(severity:)`, `results(first, after, last, before, severity, shape, focus)` as a Relay connection, `shapes(severity:)` (the broken shapes, most results first, each with `nodeShape`, `targets`, `severity`, `resultCount` and its own `results`) and `shape(id:)`. Under `mode: "explicit"` a result whose focus is not a served entity is counted and not listed.

### Result & key option shapes
- **`CompilerResult`** — `{ schema, sdl, diagnostics, nameMap, mapped, extraction, schemaOptions, extensionDefinitions, createContext, clearLoaderCache }`. `extraction` is the Pass 1 output (`RawExtraction`). `schemaOptions` is every option that shaped the schema (`DeepReadonly<Required<SchemaOptions>>`), with the value given or its default. `extensionDefinitions` is what `extensions` defined (`Readonly<Record<string, string>>`): by schema coordinate, the text SDL prints for each field they added to a type of the schema (`Type.field`) and for each type they brought (`Type`), such as `{ "Query.motto": "motto(mood: Mood): String", Mood: "enum Mood {\n  CALM\n}" }`, and `{}` without extensions. The fields come first, type after type by name and those of one type in the order the schema has them, then the types by name. A type is brought when a field of an extension refers to it, directly or through another brought type, and the schema does not have it without the extensions. It holds everything of an extension that an SDL says, and no function. Both are frozen at every depth, and the types say so. `schemaOptions` is a copy that shares nothing with the options `compile` was given, so a later change to those reaches neither the schema nor an artifact; `compile` throws an `Error` that names the option when `mappings`, `nonNullOverrides` or `standardVocabFields` holds a value that is not plain data, such as a function. `serializeExtraction` writes these three into a boot artifact.
- **`CompileOptions`** — `SchemaOptions & RuntimeOptions`, every option of `compile`.
- **`SchemaOptions`** — the options that shape the schema or its printed SDL. All of them are plain data, and an extraction artifact holds them:
  - `mappings` — renames, cardinality and shape of types and fields. Deprecated: prefer the `graphql:` annotations; a key shadowing an annotation wins with `A005`.
  - `relay` (default `true`) — the `Node` interface, the connections and the root query fields.
  - `incremental` (default `false`) — the `@defer` and `@stream` directives.
  - `nonNullOverrides` — fields promoted to non-null. Deprecated: prefer `graphql:nonNull`, OR-merged.
  - `mode` (`"auto"`|`"annotated"`|`"explicit"`) — which classes are projected, and how.
  - `prefixing` (`"none"`|`"all"`) — the names of the fields.
  - `validationReport` (default `true`) — `false` leaves `Query.validation`, `EntityMeta.violations` and their types out of the schema.
  - `provider`, `revision` — stamped into the header of the SDL.
  - `standardVocabFields` — standard-vocabulary properties added as fields. Deprecated.
- **`RuntimeOptions`** — functions, and settings that change no type and no field:
  - `extensions` — fields the consumer adds to the generated types. They shape the schema too, but they hold resolvers and graphql type objects, which are not data: an extraction artifact holds only what they define, as SDL prints it (the fields they add and the types they bring), and every boot passes them again. A boot is refused when its extensions define another field or type, or the same one differently; what an SDL does not say, such as their resolvers, is not compared.
  - `onRuntimeWarning` — called for a value that a resolver could not coerce.
  - `loaderCache` (`"request"`|`"process"`), `processCacheSize` — the scope and the size of the loader caches. A context made over a promise of a store has caches of its own, whatever `loaderCache` says.
- **`FieldPrefixing`** — `"none"` (default) | `"all"`. `"all"` namespace-prefixes every generated field name (`lib:uri` → `libUri`). It always clears an `M005` — the structural names the compiler owns carry no prefix — but clears an `M001` only when the two colliding IRIs sit in **different** namespaces (`ex:name` + `ds:name` → `exName` + `dsName`). Same-namespace claimants take the same prefix and collide again (`ex:name` and `ex:hasName` both strip to `name`, both become `exName`), so that case still needs a `mappings` rename. An explicit `mappings[…].graphqlName` is never prefixed.
- **`ProjectionMode`** — `"auto"` | `"annotated"` (default) | `"explicit"`, stamped into the SDL provenance header. `"auto"` never consults the `graphql:` annotation overlay (broken annotations still compile; `A006` notes ignored assertions). `"annotated"` binds the overlay per term over the heuristics. `"explicit"` projects only classes annotated `graphql:expose true` — everything else is skipped with the aggregated `A007`, a field whose range class is unexposed is omitted with `A008`, and an unexposed class's TBox `instances`/`instanceCount` answer empty/0 while the browser stays complete.
- **`CustomMapping`** — `{ graphqlName?, singular?, abstract?, embeddable?, inverse?: { graphqlName } }`, keyed by IRI or prefixed name in `CustomMappings`. Deprecated as the primary transport: declare the same knobs as `graphql:` annotations on the ontology terms; a config key keeps working and wins per key (`A005`). The synthetic `inverse: { graphqlName }` form stays config-only.
- **`GraphqlOverlay`** — the resolved `graphql:` annotation overlay on `OntologyIR.graphql`: `classes` (`name`, `abstract`, `embeddable`, `expose`, `titleFrom`/`labelFrom`/`commentFrom`/`definitionFrom`), `properties` (`name`, `singular`, `nonNull`, `inverse`, `searchable` — IR capture only), and the validated `prefixes` map.

---

## A store that enforces its shapes

### `storeRefusal(store)`
```ts
storeRefusal(store: Store): StoreRefusal | undefined
```
Why a store made with `validation: "enforce"` is not served, or `undefined` when it is: its recorded run completed with no result at `sh:Violation`. A store in another mode is never refused. `StoreRefusal` is `{ reason, message, violations, details? }`, and `reason` is `"failed"` (the run could not complete) or `"violations"` (the run has a result at `sh:Violation`). The schema's own resolvers and `executeLocal` ask it for every operation that reads the store's data, and answer one error whose `extensions.code` is `STORE_NOT_CONFORMING`. A store that enforces its shapes always holds its run, which the `Store` type states: checking the mode is enough.

---

## Artifact

### `serializeExtraction(compiled, sourcesHash)` / `deserializeExtraction(artifact)`
```ts
serializeExtraction(compiled: Pick<CompilerResult, "extraction" | "schemaOptions" | "extensionDefinitions">, sourcesHash: string): string
deserializeExtraction(artifact: string | SerializedExtraction): { extraction: RawExtraction; sourcesHash: string; options: Required<SchemaOptions>; extensionDefinitions: Record<string, string> }
```
Codec for the boot artifact. Pass `serializeExtraction` the result of `compile` (or of a boot). It writes the extraction, every schema option with the value the compile used (`options`), and what the compile's extensions defined (`extensionDefinitions`). No default is left for a boot to apply, so a later version of the library that changes a default boots the same schema from the artifact. Code that assembles an extraction without `compile` states the three members itself.

The extraction does not depend on these options: replace values in the `options` of a parsed artifact (`{ ...artifact.options, relay: false }`), and `compileFromExtraction` boots the schema that a compile of the same sources with the new options gives. Replace `extensionDefinitions` to boot with other extensions than the compile had: state what those define, as a compile with them gives it.

`extensionDefinitions` is compared as text that `graphql` printed, and the package pins `graphql` to one version. A change of that version which prints a description, a default or any other part of a definition differently must change `ARTIFACT_VERSION` in the same release: otherwise an artifact built before it is refused as if its extensions had changed.

`deserializeExtraction` throws when the artifact's `version` is not `ARTIFACT_VERSION`; the message names both and says to regenerate. An artifact of another version is never converted: each version added something that the ones before it do not say, so a converted artifact could boot another schema than the one its sources compile to. The cost is one recompile. It also throws when an artifact of the current version states no `options`, leaves a schema option out of them (the message names each one), or states no `extensionDefinitions`; and when one of these, or a value inside one, is another kind of value than it must be, such as `relay: "false"`, a `mode` that is none of the three or `nonNullOverrides: { Thing: "name" }`, which only an artifact changed by hand holds. That message has one line for each option that holds such a value, with the place of the first (`options.nonNullOverrides["Thing"]`), the value and what is expected. A compile does not check the kind of an option it is given from untyped code, so an artifact it wrote from such a value is refused in the same way.

The `graphqlAnnotations` field is optional in the current format: an extraction assembled by hand rather than by `serializeExtraction` may omit it, and it then reads as `[]`. An artifact older than its sources — one built before they gained an annotation, say — is not caught here: nothing in this package compares `sourcesHash`. The caller compares it with `hashSources` of the sources it loads and calls `compile(store)` on a mismatch.

### `hashSources(contents)`
```ts
hashSources(contents: Iterable<string>): string
```
FNV-1a fingerprint of the loaded TTL sources — the freshness key for `compileFromExtraction`.

### `ARTIFACT_VERSION`
The artifact format version (a number). It moves when the serialized shape changes, or the default of an option that the artifact leaves unstated; artifacts of another version are refused.

---

## Local execution & incremental delivery

### `executeLocal(args)`
```ts
executeLocal(args: { schema, source: string, document?: DocumentNode, variableValues?, contextValue: CompilerContext, operationName?, abortSignal?: AbortSignal }): Promise<LocalExecutionResult>
```
In-process execution (no HTTP). Plain documents return an `ExecutionResult`; `@defer`/`@stream` (or any incremental-capable schema) return `IncrementalResults`. Pass `document` to skip an internal parse.

An `IncrementalResults` has three members: `initialResult`, `subsequentResults`, and `operation`, the operation it answers (`ExecutedOperation`: `schema`, `document`, `variableValues`, `operationName`, all read-only, and not the context). `adaptToRelayPayloads` reads `operation` to find the deferred fragments that graphql does not announce, so its parameter requires the member: a copy made with a spread keeps it, and an incremental result without it is a type error. A caller of graphql's own `experimentalExecuteIncrementally` adds it from the arguments it gave the executor: `{ ...results, operation: { schema, document, variableValues, operationName } }`; each member takes what graphql's `ExecutionArgs` takes for it, `null` included.

The member must be those very arguments. The first read of `adaptToRelayPayloads` throws, before any payload, when an incremental result has no `operation` (``the incremental result has no `operation` member``), when the member has no `schema` or no parsed `document` (``the `operation` member of the incremental result has no `schema` ``, ``… has no parsed `document` ``), or when graphql refuses the one it has (``the `operation` member of the incremental result is not the operation that was executed``, followed by graphql's reasons, which are also the `cause`): a required variable without a value, no `operationName` for a document that holds several operations, a name the document does not hold. Values that differ from those executed and are still valid cannot be detected: with `@defer(if: $on)`, `on: false` in the member where the execution had `on: true` leaves out a payload, with no error. The check is graphql's own, which coerces the variables a second time: the `parseValue` of a custom scalar runs again on each value, so it must give the same answer twice.

`LocalExecutionResult` is `(ExecutionResult & { initialResult?: never }) | IncrementalResults`: an incremental result without its `operation` is not accepted as a plain result, whatever other members it has.

`abortSignal` cancels the execution. It is handed to graphql's executor, so the settlement is graphql's and depends on the moment of the abort; it is kept nowhere. `adaptToRelayPayloads` and `mergeIncremental` refuse a stream that was cut short without it, and the adapter, given the same signal, yields no payload once it aborts. Test `signal.aborted`, not the error class:

- aborted before graphql starts: the promise rejects with `signal.reason`, and no loader is called;
- aborted while graphql executes: the promise rejects with graphql's `AbortedGraphQLExecutionError`, whose `cause` is `signal.reason`; loader calls that graphql had already reached may still follow and read the store;
- aborted after the initial result of a deferred operation: graphql ends the stream. A `subsequentResults.next()` that is waiting, or called at once, rejects with `signal.reason`; one called later resolves as done, with no payload whose `hasNext` is `false` before it. Every complete stream ends with such a payload, so a caller that reads the stream itself takes one that ends without it as cut short; a stream nobody reads rejects nothing;
- aborted after the last payload: nothing happens.

The steps before graphql's executor are not cancelled: a syntax error, a validation error and the refusal of a store that enforces its shapes are answered as an errors result even when the signal is already aborted, and the wait for a lazy `Promise<Store>` lasts until that promise settles. Over a store that enforces its shapes and conforms, the deferred payloads are drained inside `executeLocal`, so an abort during the drain rejects its promise with `signal.reason`.

### `mergeIncremental(results)` / `isIncrementalResults(result)`
```ts
mergeIncremental(results: Pick<IncrementalResults, "initialResult" | "subsequentResults">): Promise<ExecutionResult>
```
Drain an incremental stream into one complete `{ data, errors }`. It reads no `operation`, so it takes a result of graphql's own executor as it is. Hand the result over with its stream unread: a payload already read from `subsequentResults` is not seen, the last payload still says `hasNext: false`, and the result is answered as whole with that payload's data missing. Of an unread stream the result is whole or the promise rejects: graphql ends every complete stream with a payload whose `hasNext` is `false`, and a stream that ends without it, because its execution was aborted or its `subsequentResults` was closed with `return()`, is not merged from the part that arrived. The promise then rejects with an error that says ``the stream of the incremental result ended before its last payload``. An initial result whose `hasNext` is `false` is complete with no later payload. It takes no abort signal. When the execution aborts while a read of the stream is waiting, graphql rejects that read and the promise rejects with the reason of the abort; when the stream is read later, it ends short and the promise rejects with the error above. A caller that aborted on purpose tests `signal.aborted`, not the error. The type guard distinguishes a stream from a plain result, for what `executeLocal` returns: a result of graphql's own executor has no `operation` and is not a `LocalExecutionResult`, so test `"initialResult" in result` on it.

### `adaptToRelayPayloads(result, options?)`
```ts
adaptToRelayPayloads(result: LocalExecutionResult, options?: { signal?: AbortSignal }): AsyncGenerator<RelayLegacyPayload, void, void>
```
Translate what `executeLocal` returns into the payloads Relay's network layer consumes.

- A plain result yields exactly one payload: its `data` when it has one, its `errors` when it has some, its `extensions`, with `is_final` added. It has no `path`. The mark matters for a store that enforces its shapes, which answers a `@defer` operation in one plain result: Relay reads the deferred fragments out of that payload only when it is final. Relay then warns, in development, that the operation ran in non-streaming mode.
- An incremental result yields several, in Relay's legacy `path`/`label`/`is_final` shape: the initial payload, then one payload for each streamed item and one for each deferred fragment, with its `path`, its `label` and its errors, and `extensions.is_final` on the last. **`@experimental`** — coupled to the graphql v17 payload format.

The payload of a deferred fragment is at the fragment's own path and holds all the data delivered so far at that path, not only what is new. graphql leaves out what an earlier payload held; Relay reads each payload on its own and takes a missing field for one the server did not send. The payloads come in the order in which graphql finishes the fragments, and none waits for another.

- The cost: a payload grows by what was already delivered at its path. A fragment on a list item repeats that item; each fragment on the root repeats the whole result. The adapter keeps the whole result until the stream ends.
- An error is yielded with the fragment graphql names for it. That is one fragment, unless a field that several fragments share fails and cannot be null: each of them fails, and each yields the error. A field that failed is left out of the payloads that follow its error, because Relay would drop the error on reading the field again. It is found by the error's `path`; an error without one leaves its field in, and a list item that an error emptied stays, as `null`, since the items after it would change places without it.
- graphql does not announce a fragment whose every field an earlier payload already held. It is found in `result.operation` and gets its payload too, as soon as what is around it is delivered, which is the fragment it is in, the streamed item it is on, or else the initial payload: Relay runs a handle that the fragment declares (`@connection`), and applies a fragment deferred inside it, only on a payload of its own. It is found where its type condition holds; on an interface or a union that takes the `__typename` that relay-compiler selects, under any alias that is not also the key of another field there, and without one a fragment on a narrower type gets no payload. Fragments are told apart by label and path, so two without a label on the same object count as one: when either adds nothing, the two get one payload. relay-compiler labels every deferred fragment. An operation that passes arguments to fragments, an experiment of graphql's parser, has only the fragments graphql announces.
- A streamed item that is null, or that an error emptied, is a payload whose `data` is null, and relay-runtime 21 rejects the operation on it. Only when it is the last payload and has no error does Relay skip it instead, and the item is then missing from the list. A null item that comes with the initial payload is read as null. Put `@stream` only on a list that holds no null item.
- A payload is never changed after it is yielded. Two payloads can share an object: read them and do not change them.

The payloads are plain data. Each `GraphQLError` is yielded as the object its `toJSON()` returns (`message`, and `locations`, `path` and `extensions` when it has them), and an error that is not an instance is yielded as given; the clone that `structuredClone` or `postMessage` makes of a payload is therefore equal to it in content. What a custom resolver returns, and the `extensions` it gives an error, are yielded as they are: a function in one of them makes the payload impossible to clone.

The objects in `data` have no prototype: graphql builds its results with `Object.create(null)`, and the objects the adapter builds for a deferred fragment are the same. As observed, relay-runtime 21.0.1 accepts them and relay-runtime 18.2.0 failed on them with `hasOwnProperty is not a function`; no other version was tried. An application whose Relay fails so copies each payload in its own fetch function, for example with `structuredClone`, whose clone has prototypes. The adapter makes no copy.

Hand an incremental result over with its stream unread: a payload already read from `subsequentResults` is not seen, the last payload still says `hasNext: false`, and the payloads end with `is_final` with that payload's data missing. Of an unread stream the payloads end with `is_final` or the read rejects. graphql ends every complete stream with a payload whose `hasNext` is `false`; on a stream that ends without it, because its execution was aborted or its `subsequentResults` was closed with `return()`, the adapter puts no `is_final`: the read rejects with an error that says ``the stream of the incremental result ended before its last payload``. An initial result whose `hasNext` is `false` is complete with no later payload.

`signal` is the `abortSignal` given to `executeLocal`. With it, no payload is yielded after it aborts: the next read rejects with `signal.reason`, whether the payload was still to come from graphql or already translated, and whether the result is plain or incremental. An abort after the last payload changes nothing. Without it, the payloads already translated when the execution aborts are still yielded, and so is the one payload of a plain result; the read then rejects as graphql ends the stream, with the reason of the abort when a read was waiting and with the error above otherwise.

The stream of an incremental result is closed when the read ends, however it ends: on the last payload, on an error, or when the consumer stops. What is closed is the stream given: a caller that wraps `subsequentResults` in a generator of its own must forward `return()` for the close to reach graphql, and a generator function forwards it only once it was read from.

The fetch function an application writes for Relay over `executeLocal` and this generator is [`examples/relay/createFetch.ts`](../examples/relay/createFetch.ts); the README shows it.

### `extractStatic(options)`
```ts
extractStatic(options: { schema, mapped, context, queries: StaticQuery[] }): Promise<Map<string, ExecutionResult>>
```
Build-time static extraction: run a fixed query set, keyed by name (queries with a single `uri` variable run once per instance, keyed `"name:uri"`). Throws on non-enumerable variables.

### `createPersistedManifest(operations)` / `sha256Hex(text)`
```ts
createPersistedManifest(operations: Iterable<string>): Promise<Record<string,string>>
sha256Hex(text: string): Promise<string>
```
Build a `{ sha256 → query }` manifest from compiled client operations (Web Crypto; the Relay/Apollo persisted-query convention).

---

## Relay connection helpers

```ts
toConnection<T>(allItems: T[], args: ConnectionArgs, presorted?: boolean): Connection<T>
paginateUriWindow(uris: readonly string[], args: ConnectionArgs): UriPage
connectionFromPage<T>(entities: T[], page: UriPage): Connection<T>
emptyConnection<T>(): Connection<T>
toBase64(value: string): string         // cursor encode
fromBase64(value: string): string       // cursor decode (tolerant — garbage → "")
isEntity(v): v is EntityValue           // filter loadMany results
unwrapEntities(results): EntityValue[]  // rethrow batch errors, drop nulls
```
`toConnection` runs the full Relay algorithm over an in-memory list; `paginateUriWindow` + `connectionFromPage` are the slice-before-hydrate pair (paginate the URI list, hydrate only the page). All page sizes are clamped by the hardening domain.

---

## Hardening

```ts
isSafeIri(iri: string): boolean
clampConnectionArgs<T>(args: T, limits?: { defaultPageSize; maxPageSize }): T
createDepthLimitRule(maxDepth: number): (ctx: ValidationContext) => ASTVisitor   // a graphql ValidationRule
createSearchLimitRule(maxSearches: number): (ctx: ValidationContext) => ASTVisitor // at most maxSearches `search` selections per query
serializeSparqlString(value: string): string                                       // a SPARQL string literal that reads back as value
createBoundedCache<K,V>(maxSize: number): Map<K,V>                                // bounded LRU
maskError(error: GraphQLError, mask: boolean): GraphQLFormattedError
```
Constants: `DEFAULT_PAGE_SIZE` (50), `MAX_PAGE_SIZE` (100), `DEFAULT_MAX_QUERY_DEPTH` (20), `DEFAULT_MAX_SEARCHES` (1), `DEFAULT_PROCESS_CACHE_SIZE` (10000). See the Hardening section of `docs/architecture.md`.

---

## URI conversion

Identity inside the compiler is the absolute IRI everywhere. These two helpers serve the edges only.

```ts
toPrefixed(fullUri: string, namespaces: ReadonlyMap<string, NamespaceInfo>): string         // longest-match → "lib:dune"
toFull(prefixed: string, namespaces: ReadonlyMap<string, NamespaceInfo>): string | undefined // → full IRI, or undefined for unknown prefix
```

`toPrefixed` is a **display** helper, and the rule is that no IDENTITY-BEARING path may call it: every place it used to be called was a place the prefixed form could drift out of sync with a cursor. Its one internal caller is the `EntityMeta.curie` resolver, which writes a string nothing reads back. `toFull` expands the singular `<type>(uri:)` lookup argument, its only caller.

```ts
isAbsoluteIri(value: string): boolean   // RFC 3986 §3.1 scheme + non-empty remainder
```

The `node(id:)` admission gate — prefix-map-free, so the same id resolves identically regardless of registered prefixes.

---

## Types

The exported IR and value types: `RawExtraction`, `OntologyIR`, `MappedIR`, `ClassNode`, `PropertyNode`, `MappedType`, `MappedInterface`, `MappedField`, `RangeSpec`, `ShapeSpec`, `NameMap`, `NamespaceInfo`, `InstanceStats`, `EntityValue`, `TripleSet`, `TripleValue`, `Diagnostic`, `DiagnosticCode`, `DiagnosticSeverity`, `PassResult`, `CompileSource`, `ResolverTemplate`, `RuntimeWarningHandler`, `CompilerContext`, `ContextFactory`, `CompilerResult`, `CompileOptions`, `SchemaOptions`, `RuntimeOptions`, `StoreRefusal`, `CustomMapping`, `CustomMappings`, `NonNullOverrides`, `FieldPrefixing`, `ProjectionMode`, `SchemaExtensions`, `SchemaExtensionsInput`, `SerializedExtraction`, `Connection`, `ConnectionArgs`, `UriPage`, `IncrementalResults`, `ExecutedOperation`, `LocalExecutionResult`, `RelayLegacyPayload`, `StaticQuery`.

Every type that an exported signature names is exported too, so a caller can name what it receives:

- parts of the raw extraction: `RawClass`, `RawProperty`, `RawPropertyKind`, `RawDatatype`, `RawInverse`, `RawUnion`, `RawShaclConstraint`, `RawShapeGroup`, `RawText`, `GraphqlAnnotationRow`, `GraphqlAnnotationValueKind`;
- parts of the ontology and mapped representations: `PropertyKind`, `GraphqlOverlay`, `GraphqlClassOverlay`, `GraphqlPropertyOverlay`, `ClassRange`, `ScalarRange`, `UnionRange`, `UnknownRange`, `MappedUnion`, `FieldTypeSpec`;
- arguments: `ExecuteLocalArgs`, `ExtractStaticOptions`, `Sortable`;
- parts of an incremental result: `InitialIncrementalResult`, `SubsequentIncrementalResult`, `PendingEntry`, `IncrementalEntry`, `CompletedEntry`.

---

## `@canonical/ke-graphql/http`

### `createGraphQLHandler(schema, options)`
```ts
createGraphQLHandler(schema: GraphQLSchema, options: GraphQLHandlerOptions): (request: Request) => Promise<Response>
```
A framework-free GraphQL-over-HTTP handler: GET (query param) / POST JSON, persisted-query extension, CORS preflight, `Accept` q-values, multipart incremental delivery.

**`GraphQLHandlerOptions`** (every policy seam + the built-in hardening defaults):
`context` (required, per-request `CompilerContext`), `graphiql`, `cors`, `maxQueryLength`, `maxDepth` (default `DEFAULT_MAX_QUERY_DEPTH`, 0 disables), `maxSearches` (default `DEFAULT_MAX_SEARCHES`, 0 disables), `validationRules`, `introspection`, `persistedQueries` (`{ get, allowArbitraryQueries? }`), `hideFieldSuggestions`, `formatError`, `maskErrors` (default: production), `onOperation`, `incremental`, `incrementalFormat` (`"graphql17"`: graphql's own parts | `"relay-legacy"`: the payloads of `adaptToRelayPayloads`, in which a deferred fragment repeats what was already sent at its path), `graphiqlHtml`. Defaults are dev-vs-production aware (`NODE_ENV`; hardened where `process` is absent).

### `graphiqlHtml(endpoint)`
```ts
graphiqlHtml(endpoint: string): string
```
The default GraphiQL page (version-pinned UMD assets from unpkg). Override via `GraphQLHandlerOptions.graphiqlHtml` for air-gapped/vendored deployments.

### `OperationEvent`
The `onOperation` payload: `{ operation, duration, errors, persisted }`.
