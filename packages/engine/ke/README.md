<!-- Reference README: this is the voice standard for all package READMEs -->

# @canonical/ke

Headless triple store runtime built on [Oxigraph](https://oxigraph.org/) WASM. Load RDF data, query it with SPARQL, get typed results.

ke is a library, not a server. Import it, call `createStore()`, and query in-process. No HTTP, no daemon, no port allocation. The consumer controls the lifecycle.

## Installation

```bash
bun add @canonical/ke
```

## Quick start

```typescript
import { createStore, sparql } from "@canonical/ke";

const store = await createStore({
  sources: ["./ontology.ttl", "./data/**/*.ttl"],
  prefixes: {
    ds: "https://ds.canonical.com/",
    schema: "http://schema.org/",
  },
});

const result = await store.query(
  sparql`SELECT ?name WHERE { ?c a ds:UIBlock ; ds:name ?name }`
);
// result.type === "select"
// result.bindings === [{ name: "Button" }, { name: "Card" }, ...]
```

## Sources

A store needs data. Sources tell ke where to find it---file paths, glob patterns, or detailed config objects:

```typescript
const store = await createStore({
  sources: [
    // Simple: file path or glob
    "./ontology.ttl",
    "./data/**/*.ttl",

    // Detailed: control named graph assignment and format
    {
      patterns: ["./standards/**/*.ttl"],
      graph: "urn:pragma:standards",
      format: "turtle",
    },
  ],
});
```

Globs are resolved at creation time. Each file is read and parsed by Oxigraph. Format is auto-detected from extension (`.ttl` → Turtle, `.nt` → N-Triples, `.rdf` → RDF/XML). For control over which graph receives the data, use the detailed form.

## Prefixes

SPARQL queries require full IRIs by default: `<https://ds.canonical.com/UIBlock>`. Prefixes shorten that to `ds:UIBlock`.

Register namespace prefixes once at store creation. They are prepended as `PREFIX` declarations to every query automatically:

```typescript
const store = await createStore({
  sources: ["./data.ttl"],
  prefixes: {
    ds: "https://ds.canonical.com/",
    cso: "http://pragma.canonical.com/codestandards#",
    schema: "http://schema.org/",
  },
});

const result = await store.query(
  sparql`SELECT ?name WHERE { ?c a ds:UIBlock ; ds:name ?name }`
);

console.log(store.prefixes);
// { ds: "https://ds.canonical.com/", cso: "http://pragma...", schema: "http://schema..." }
```

## Queries

ke supports three SPARQL query forms, each returning a different result shape.

### SELECT — variable bindings

```typescript
const result = await store.query(
  sparql`SELECT ?name ?tier WHERE { ?c a ds:UIBlock ; ds:name ?name ; ds:tier ?tier }`
);
// result.type === "select"
// result.variables === ["name", "tier"]
// result.bindings === [{ name: "Button", tier: "global" }, ...]
```

### CONSTRUCT — triples

```typescript
const result = await store.query(
  sparql`CONSTRUCT { ?c ds:name ?name } WHERE { ?c a ds:UIBlock ; ds:name ?name }`
);
// result.type === "construct"
// result.triples === [{ subject: "https://...", predicate: "https://...", object: "Button" }, ...]
```

### ASK — boolean

```typescript
const result = await store.query(
  sparql`ASK { <https://ds.canonical.com/component.button> a ds:UIBlock }`
);
// result.type === "ask"
// result.result === true
```

### Type inference

The return type is narrowed at compile time based on the query string:

```typescript
const select = await store.query(sparql`SELECT ?x WHERE { ?x ?p ?o }`);
//     ^? SelectResult — TypeScript knows this is a SELECT

const ask = await store.query(sparql`ASK { ?s ?p ?o }`);
//     ^? AskResult — TypeScript knows this is an ASK
```

## SPARQL injection protection

User-supplied values in queries are a common injection vector. The `sparql` tagged template escapes all interpolated values:

```typescript
import { createNamespace, sparql } from "@canonical/ke";

const ds = createNamespace("https://ds.canonical.com/");
const userInput = "Button";

const query = sparql`SELECT ?c WHERE { ?c a ${ds("UIBlock")} ; ds:name ${userInput} }`;
// → SELECT ?c WHERE { ?c a <https://ds.canonical.com/UIBlock> ; ds:name "Button" }
//   URIs get <brackets>, strings get "quotes" with special chars escaped
```

Dangerous patterns are rejected outright:

```typescript
sparql`SELECT ?c WHERE { ?c ds:name ${"} UNION { ?x ?y ?z"} }`;
// → throws: "Potentially dangerous SPARQL value rejected"
```

## Namespace helpers

Full IRIs in code are verbose and error-prone. Namespace helpers create typed URI constructors:

```typescript
import { createNamespace, sparql } from "@canonical/ke";

const ds = createNamespace("https://ds.canonical.com/");
const rdf = createNamespace("http://www.w3.org/1999/02/22-rdf-syntax-ns#");

const query = sparql`SELECT ?name WHERE { ?c ${rdf("type")} ${ds("UIBlock")} ; ${ds("name")} ?name }`;
// → SELECT ?name WHERE { ?c <http://www.w3.org/.../type> <https://ds.../UIBlock> ; <https://ds.../name> ?name }
```

## Plugins

The store lifecycle is extensible through plugins. Three hooks, called in array order:

```typescript
import { createStore, definePlugin } from "@canonical/ke";

const logger = definePlugin({
  name: "logger",
  onLoad(source) {
    console.log(`Loading: ${source.path} (${source.format})`);
  },
  onQuery(sparql) {
    console.log(`Query: ${sparql.slice(0, 80)}...`);
    // Return a string to rewrite the query, or void to pass through
  },
  onResult(result) {
    console.log(`Result: ${result.type}`);
    // Return a modified result, or void to pass through
  },
});

const store = await createStore({
  sources: ["./data.ttl"],
  plugins: [logger],
});
```

## Cache

Parsing large TTL datasets on every boot is slow. The cache option serialises the store to N-Quads after first load, bypassing source resolution and parsing on subsequent boots:

```typescript
const store = await createStore({
  sources: ["./large-dataset/**/*.ttl"],
  cache: "./.cache/ke-store.nq",
});
// First boot: resolves globs, reads files, parses TTL, writes cache
// Subsequent boots: loads from cache (skips source resolution + parsing)

// Force a full reload (bypasses cache)
await store.reload({ force: true });
```

The cache is written atomically (temp file + rename) with a sha256 sidecar file (`${cache}.sha256`) beside it. On boot, a verified checksum lets the N-Quads load skip parser validation; a mismatched or missing sidecar falls back to strict parsing. The sidecar detects accidental corruption, not tampering — anything that can write the cache file can write a matching sidecar too. A cache whose checksum verifies may therefore contain IRIs strict parsing would reject; the sidecar's job is only to make the dumps ke itself wrote cheap to trust.

## Dump

A store hands its content over as text, and another store is made from that text. `store.dump()` returns the quads as N-Quads, the format that keeps the named graphs; `createStore({ dump })` loads it before the sources:

```typescript
import { createHash } from "node:crypto";

const nquads = store.dump();
const sha256 = createHash("sha256").update(nquads).digest("hex");
// Keep both wherever suits: a file, a bundle, a response body.

const copy = await createStore({ sources: [], dump: { nquads, sha256 } });
```

ke reads and writes no file for a dump: where the text lives is the caller's choice. The dump leaves the validation graph out, so a store made from it runs its own validation. Blank nodes get new labels at every load, so two dumps of the same data differ in those labels.

A store holds terms the N-Quads parser refuses, such as an IRI that is not absolute, and its dump holds them too. When `sha256` is the SHA-256 of `nquads`, the text is proven to be the one that was hashed and is loaded without the parser's checks. With no checksum, or one that does not match, the text is parsed strictly, as a source is. A dump the parser refuses makes `createStore()` reject. The checksum detects accidental corruption, not tampering: anything that can change the text can change its checksum too.

## HTTP handler

ke runs in-process by default, but the SPARQL Protocol handler at `@canonical/ke/http` exposes the store over HTTP when needed:

```typescript
import { createStore } from "@canonical/ke";
import { createSparqlHandler } from "@canonical/ke/http";

const store = await createStore({ sources: ["./data.ttl"] });
const handler = createSparqlHandler(store, { cors: true, maxQueryLength: 10_000 });

Bun.serve({ fetch: handler, port: 3030 });
```

Supports GET `?query=`, POST `application/sparql-query`, and POST form-urlencoded per the [W3C SPARQL Protocol](https://www.w3.org/TR/sparql11-protocol/).

## Named graphs

Named graphs track where data comes from. Load sources into separate graphs for provenance, then query across all of them or scope to a specific graph:

```typescript
const store = await createStore({
  sources: [
    { patterns: ["./ontology.ttl"], graph: "urn:pragma:ontology" },
    { patterns: ["./data/*.ttl"], graph: "urn:pragma:data" },
    { patterns: ["./standards/*.ttl"], graph: "urn:pragma:standards" },
  ],
});

// All graphs are queryable by default: the default graph is their union
const all = await store.query(sparql`SELECT ?s WHERE { ?s a ds:UIBlock }`);

// Scope to a specific graph with GRAPH clause
const onlyData = await store.query(
  sparql`SELECT ?s WHERE { GRAPH <urn:pragma:data> { ?s a ds:UIBlock } }`
);
```

## SHACL validation

`store.validate()` checks the graph the store holds against [SHACL](https://www.w3.org/TR/shacl12-core/) shapes and returns a validation report. Each shape is compiled to SPARQL and run inside the store, so validation needs no other engine.

```typescript
const store = await createStore({ sources: ["./data/**/*.ttl"] });

const report = await store.validate({ shapes: ["./shapes.ttl"] });
// report.conforms === false
// report.results === [{
//   focus: { termType: "NamedNode", value: "https://ds.canonical.com/button" },
//   path: { kind: "predicate", iri: "https://ds.canonical.com/name" },
//   component: "http://www.w3.org/ns/shacl#MinCountConstraintComponent",
//   severity: "http://www.w3.org/ns/shacl#Violation",
//   sourceShape: { termType: "NamedNode", value: "https://ds.canonical.com/ComponentShape" },
//   messages: [],
// }]
```

Results come in a stable order: by focus node, path, component, value and source shape (by its stable identity, so the order is the same on every load).

Validate only some nodes by naming them; every other option keeps its meaning:

```typescript
const report = await store.validate({
  focus: ["https://ds.canonical.com/global.component.button"],
});
```

The options:

| Option | Default | Meaning |
|--------|---------|---------|
| `shapes` | the store itself | Sources of the shapes graph, in the forms `sources` takes. They are loaded apart from the data. |
| `profile` | `"shacl-1.2"` | The SHACL version: `"shacl-1.2"` (SHACL 1.2 Core) or `"shacl-1.0"` (the SHACL 1.0 Recommendation). |
| `focus` | every focus node | IRIs of the focus nodes to validate. Only their results are computed. A focused run is not cheaper than a full one: the targets are still found over the whole graph. |
| `conformanceDisallows` | `sh:Violation`, `sh:Warning`, `sh:Info` | SHACL 1.2 only: the severities that make the graph non-conforming. |

The profile is chosen once per call. Under `"shacl-1.0"`, every result makes the graph non-conforming, severities and messages come from shapes only, and the SHACL 1.2 additions are not read. Under `"shacl-1.2"`, constraints can also carry their own `sh:severity`, `sh:message` and `sh:deactivated` on reifiers of their triples, shapes can have conditions (`sh:condition`), and the 1.2 components and targets apply.

What is supported:

- Every SHACL Core constraint component of both versions, including the SHACL 1.2 list, pair and class-hierarchy components, `sh:closed sh:ByTypes`, `sh:reifierShape` and `sh:uniqueValuesFor`.
- Node, class, implicit class, subjects-of and objects-of targets; in 1.2 also `sh:targetWhere` and `sh:shape`.
- Property paths of every kind, constant `sh:values` and `sh:defaultValue`. A non-constant node expression in either is refused with an error that names the shape.
- `sh:sparql` constraints written as SELECT queries: one result per solution, with `?value` defaulting to the focus node, `?path`, `?message` and `?failure` read. The query is read as tokens, so strings, IRIs and comments are never rewritten. `$this` is bound to the focus node in the query and in every subquery that uses it: SHACL 1.2 adds it to such a subquery's projection (and `GROUP BY`), and SHACL 1.0 refuses a subquery that does not project it. A SELECT that aggregates without `GROUP BY` and does not project `$this` is refused. `$PATH` becomes the path of a property shape. Under SHACL 1.0, `$currentShape` is the shape (refused for a blank shape) and `$shapesGraph` is refused; under 1.2 neither is pre-bound. Prefixed names are written out with the constraint's own prefixes (`sh:prefixes`, then the query's `PREFIX` lines) and relative IRIs resolved against its own `BASE`, so constraints never share declarations. `MINUS` and `SERVICE` are refused, `VALUES` is refused under 1.0 and, under 1.2, only when it binds `$this`; `AS $this` is refused under both. Results take the constraint node's `sh:severity` under 1.2 and the shape's under 1.0. A `?failure` from a constraint inside a referenced shape also fails the validation.

What is not:

- **Recursive shapes** are refused with an error that names the cycle, because each referenced shape is inlined into the query that uses it. A shape reached twice for the same node is written once, but one reached along many distinct routes is written once per route, so a query that would grow past 4,000,000 characters is refused with an error that names the shape.
- **Nested `?failure` is checked broadly.** A `sh:sparql` constraint inside a referenced shape that can report `?failure` is also run on its own, for any focus node, so a failure it reports fails the validation even for a node the referencing shape never reaches.
- **Blank nodes cannot be named in a query.** A blank `sh:targetNode` targets nothing, a blank node cannot be passed as `focus`, and comparing with a blank node (`sh:hasValue []`, a blank member of `sh:in`) is refused with an error. Blank nodes reached through data, such as the values of a path, are validated as usual.
- **Node expressions** beyond constant IRIs and literals, SPARQL-based constraint components, `sh:SelectExpression` targets and rules.
- **Literals Oxigraph rewrites.** Oxigraph stores typed literals in canonical form when it loads them: `"1"^^xsd:boolean` becomes `"true"`, `"01"^^xsd:integer` becomes `"1"`, `"1.0E0"^^xsd:double` becomes `"1"^^xsd:double`, and a valid literal of an integer type derived from `xsd:integer` becomes a plain `xsd:integer` (`"7"^^xsd:byte` becomes `"7"^^xsd:integer`). Ill-typed literals such as `"c"^^xsd:byte` keep their datatype. Validation only ever sees the stored form, which has these consequences:
  - `sh:datatype` with an integer type derived from `xsd:integer` accepts any `xsd:integer` in the type's range, since a valid value of the type is stored as one: `sh:datatype xsd:nonNegativeInteger` accepts a plain `5`, and `sh:datatype xsd:byte` accepts `"5"^^xsd:integer`. An out-of-range value such as `"300"^^xsd:byte` is still flagged.
  - `sh:datatype xsd:integer` accepts `"5"^^xsd:byte`, which is stored as `"5"^^xsd:integer`.
  - `sh:in`, `sh:hasValue`, `sh:pattern`, `sh:minLength`, `sh:maxLength` and the other string constraints see the canonical form: `"01"^^xsd:integer` matches `sh:in ( 1 )` and has length 1, and `"4"^^xsd:byte` matches `sh:in ( 4 )`.
  - A literal whose lexical form is valid only after canonicalisation, such as `" 5"^^xsd:int` with its leading space, is flagged as ill-formed by `sh:datatype`, a minor false positive.
- **Zero-length paths need care.** Oxigraph gives no zero-length match from a term that is the subject or object of no triple, such as a literal focus node or an IRI absent from the data, wherever the zero-length step sits in the path. The compiler adds that match itself for every path that can match with no step.

The package runs the W3C SHACL test suites in its tests. SHACL 1.0 Core passes 96 of 98 cases and SHACL 1.2 Core 170 of 173; those failures all come from the literal rewriting above. The SPARQL pre-binding suites pass 12 of 14 cases (1.0) and 12 of 13 (1.2); their failures need `$shapesGraph` or SPARQL-based constraint components. Every expected failure is listed by name and reason in `src/testing/integration/shaclConformance.test.ts`. The suites are vendored under `src/testing/fixtures/w3c-shacl` from [w3c/data-shapes](https://github.com/w3c/data-shapes) at commit `0d4b2d0bb12fffa152a47f3a052dbef683768038` (the `tests/core`, `tests/sparql/node`, `tests/sparql/property` and `tests/sparql/pre-binding` folders of `data-shapes-test-suite` and `shacl12-test-suite`), under the W3C licence copied beside them.

## Describing shapes

`store.describeShapes()` returns what the validator reads from the shapes, as plain data: every shape with its targets, its property shapes, its conditions, whether it is deactivated, its active constraints (component, effective severity, parameters, the shapes they refer to) and its presentation hints (`sh:name`, `sh:description`, `sh:order`, `sh:group`, `sh:defaultValue`), plus the property groups the shapes name. A group, and a shape's `group`, is known by a stable identity: a named group's IRI, a blank group's `urn:ke:group:<digest>` (a digest of what it says, never its label in the store), and groups are listed named ones first by IRI, then blank ones by their labels and identities, so the same shapes describe the same way on every load. It is read by the validator's own reader under the same profile, so a consumer — a schema compiler, a form — and `validate()` agree on what is deactivated, conditional or at which severity. Plugins reach it as `ctx.describeShapes()`.

A shape's severity is its own: a property shape under a node shape with `sh:severity sh:Warning` is still at `sh:Violation` unless it says otherwise, as SHACL defines. Put `sh:severity` on each property shape you mean to soften.

`describeValidationResult(result, { prefixes, lang })` puts one result into words: `{ thing, property, message }`, where `message` is the shape's `sh:message` (in `lang`, else untagged), else a sentence for the constraint component that names the thing and the property.

## Validation modes

`createStore({ validation })` decides whether the store validates itself:

| Mode | What the store does |
|------|---------------------|
| `"off"` (default) | Nothing. `store.validation` is undefined and the validation graph is empty. |
| `"report"` | After every load and reload, once the plugins ran, validates its graph against its own shapes under SHACL 1.2, keeps the run as `store.validation` and writes it into the named graph `urn:ke:validation` (`VALIDATION_GRAPH`). The data is served whatever the report says: a shape the validator cannot read makes a *failed run* — no results, `conforms: false`, and `error` saying why — never an exception. |
| `"enforce"` | Validates exactly as `"report"` does, and declares that the data may be served only while the latest run completed with no result at `sh:Violation`. The store itself still answers every query and keeps its report, so what is broken stays readable; a consumer that serves the data reads `store.validationMode` and refuses to serve it while the run failed or has a violation. `@canonical/ke-graphql` does: it refuses every operation that reads the data, but the report, while the store does not conform. The mode promises only "no violation of the shapes loaded": it makes no field required and needs no particular graph. Warnings and infos never refuse. |

A run's `conforms` follows SHACL: under SHACL 1.2 it is false as soon as there is any result, a warning or an info included. Only results at `sh:Violation` make data invalid, so read the severities to tell a broken graph from one that only has warnings.

The validation graph holds the run in the SHACL results vocabulary: one `sh:ValidationReport` (`urn:ke:validation#report`) with `sh:conforms` and one `sh:result` per result, each a `sh:ValidationResult` with `sh:focusNode`, `sh:resultPath`, `sh:value`, `sh:sourceShape`, `sh:sourceConstraint`, `sh:sourceConstraintComponent`, `sh:resultSeverity` and `sh:resultMessage`, plus `urn:ke:validation#shape`, the source shape's stable identity. A failed run carries `urn:ke:validation#error` on the report node instead of results. About nine triples per result.

- **Where it lives.** The validation graph is part of the default graph, like every graph of the store, so a query reads results beside the data with or without `GRAPH <urn:ke:validation>`, and no other query pays for it. It also means a query over "everything" sees the report: `?x a ?class` counts `sh:ValidationReport` and `sh:ValidationResult`, and `COUNT(*)` counts its triples. To read the data only, exclude the graph on the subject you count, `FILTER NOT EXISTS { GRAPH <urn:ke:validation> { ?x ?anyP ?anyO } }`; the graph's name is exported as `VALIDATION_GRAPH`, and its subjects are IRIs under `urn:ke:validation#` plus the blank nodes of complex result paths. `store.size` does not count the report. A source may not load into the validation graph, and the engine only ever removes triples it wrote there.
- **No run reads it.** A recorded run (at boot, at reload, on the cache path of reload) validates a newly built graph, which holds no report yet. `store.validate()`, with or without `shapes` or `focus`, takes the report's quads out of the store and puts the same quads back around the validation, which is synchronous: no other code, so no query, runs in between, and nothing can see the report missing. So no run ever sees a report as data, shapes, focus nodes or values, and two runs on the same data give the same results.
- **When it changes.** Each run replaces the report in one synchronous step, so a query sees the old report or the new one, never a mix. A reload builds the new graph beside the one being served and swaps it in, with its plugin APIs and its run, in one synchronous step: until then every query reads the previous graph whole, with its report and `store.validation`; a reload that fails, or that a newer reload overtook, leaves them in place; the previous graph is then released, and the cache is written only for a graph that was swapped in. A context handed to a plugin follows the graph the store serves (a reload's own context reads the graph it builds until the reload is over), so it never reads a released graph. With validation off, the engine writes nothing. The cache file never holds a report.
- **Identity.** A result is an IRI, `urn:ke:validation#result-<digest>`, minted from the fields that tell results apart with blank nodes left out, so the same data gives the same triples and a result keeps its IRI across reloads and while other results come and go; `ValidationResult.id` carries it. A shape's identity is its IRI, or for a blank-node shape `urn:ke:shape:<digest>`, a digest of its parents' identities, path, targets, constraints, messages and hints, each sorted: the same on every load whatever the order of the triples, and different as soon as anything the shape says changes. `sh:sourceShape` still points at the real node (a blank-node label is stable within one load only); group by `urn:ke:validation#shape` across loads.
- **Messages.** `{$this}`, `{$value}`, `{$path}` and `{$<parameter>}` (as `{$minCount}`) in a `sh:message` are filled; a placeholder with no value is removed.
- **Size.** There is no cap: the triples grow with the results, about nine each, and SPARQL pages them with `LIMIT` and `OFFSET`.

Which components break which shape, violations only:

```sparql
PREFIX sh: <http://www.w3.org/ns/shacl#>
PREFIX ds: <https://ds.canonical.com/>
SELECT ?component ?shape ?path ?message WHERE {
  GRAPH <urn:ke:validation> {
    ?result sh:focusNode ?component ;
            <urn:ke:validation#shape> ?shape ;
            sh:resultSeverity sh:Violation .
    OPTIONAL { ?result sh:resultPath ?path }
    OPTIONAL { ?result sh:resultMessage ?message }
  }
  ?component a ds:Component .
}
ORDER BY ?shape ?component
```

## Testing

| Aspect | Detail |
|--------|--------|
| Test files | 40 (unit + integration) |
| Environment | Node (vitest) |
| Coverage | 100% enforced (statements, branches, functions, lines) |
| Posture | Enforced |
| Visual regression | Not applicable (no UI) |

ke provides test utilities at `@canonical/ke/testing`, an experimental subpath built with the package:

```typescript
import { createTestStore, registerMatchers } from "@canonical/ke/testing";
import { sparql } from "@canonical/ke";

registerMatchers(); // adds toContainTriple, toContainBinding

test("finds components", async () => {
  const { store, cleanup } = await createTestStore({
    ttl: `
      @prefix ds: <https://ds.canonical.com/> .
      ds:button a ds:UIBlock ; ds:name "Button" .
    `,
    prefixes: { ds: "https://ds.canonical.com/" },
  });

  const result = await store.query(
    sparql`SELECT ?name WHERE { ?c a ds:UIBlock ; ds:name ?name }`
  );

  expect(result.bindings).toContainBinding("name", "Button");
  cleanup();
});
```

## API summary

| Export | Description |
|--------|-------------|
| `createStore(config)` | Create a store from TTL sources (sole entry point) |
| `sparql\`...\`` | Tagged template for safe SPARQL construction |
| `createNamespace(iri)` | Create a typed URI constructor |
| `definePlugin(plugin)` | Define a plugin with type inference |
| `escapeSparqlValue(v)` | Escape a value for SPARQL interpolation |
| `escapeSparqlURI(uri)` | Wrap a URI in angle brackets |
| `markAsURI(str)` | Mark a string as a URI at runtime |
| `store.dump()` | The store's quads as N-Quads, without the validation graph |
| `createStore({ dump })` | Make a store from a dump: `{ nquads, sha256? }` |
| `store.validate(options)` | Validate the store against SHACL shapes |
| `store.describeShapes(options)` | Describe the store's SHACL shapes as data |
| `store.validation` | The latest recorded run, under `validation: "report"` or `"enforce"` |
| `store.validationMode` | How the store validates itself (also on a plugin's context) |
| `describeValidationResult(result, options)` | Put a validation result into words |
| `VALIDATION_GRAPH` | The named graph that holds the recorded run |
| `DEFINITIONS_GRAPH` | The named graph to load definitions (ontologies, shapes) into. A shape described there is validated as described there: data can add shapes, never alter, deactivate, condition or default one of these. A source is Turtle, N-Triples or RDF/XML, none of which names a graph, so data writes into it only through a source configured for it or a plugin's `ctx.load`/`ctx.update` |

### Sub-path exports

| Import path | Description |
|-------------|-------------|
| `@canonical/ke` | Core API |
| `@canonical/ke/http` | SPARQL Protocol HTTP handler |
| `@canonical/ke/testing` | Test utilities (createTestStore, validateTurtle, matchers) |

## Trade-offs

ke uses Oxigraph compiled to WASM. This means the store runs anywhere JavaScript runs---Node, Bun, browsers---without native dependencies. The trade-off is a ~4MB WASM binary added to the bundle, and Oxigraph's SPARQL coverage, which implements SPARQL 1.1 Query but not SPARQL 1.1 Update (no INSERT/DELETE). Data mutation happens through `reload()`, not through SPARQL.

## Licence

LGPL-3.0
