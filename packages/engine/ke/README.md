<!-- Reference README: this is the voice standard for all package READMEs -->

# @canonical/ke

Headless triple store runtime built on [Oxigraph](https://oxigraph.org/) WASM. Load RDF data, query it with SPARQL, get typed results.

ke is a library, not a server. Import it, call `createStore()`, and query in-process. No HTTP, no daemon, no port allocation. A store lives until the consumer releases it: `store[Symbol.dispose]()`, or a `using` declaration, frees its memory at once, where a store that is only dropped keeps it until the JavaScript engine collects the store, if it does (see [Releasing a store](#releasing-a-store)).

## Installation

```bash
bun add @canonical/ke
```

## Quick start

On Node, `@canonical/ke/node` loads the engine and reads the files:

```typescript
import { createStore, sparql } from "@canonical/ke";
import { loadEngine, readSources } from "@canonical/ke/node";

const store = await createStore({
  engine: await loadEngine(),
  sources: readSources({
    patterns: ["ontology.ttl", "data/**/*.ttl"],
    cwd: import.meta.dirname,
  }),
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

`@canonical/ke` itself reads no file and loads no engine, so it runs wherever WebAssembly does. See [In a browser](#in-a-browser) for the engine there. The examples below take an `engine` from either.

## Sources

A store needs data. A source is RDF text the caller holds, with what loading it needs to know:

```typescript
const store = await createStore({
  engine,
  sources: [
    { content: turtleText },
    { content: standardsText, graph: "urn:pragma:standards" },
    { content: nquadsText, format: "nquads", label: "data.nq" },
  ],
});
```

| Field | Default | Meaning |
|-------|---------|---------|
| `content` | required | The RDF text. |
| `format` | `"turtle"` | `"turtle"`, `"ntriples"`, `"nquads"` or `"rdfxml"`. |
| `graph` | the default graph | The named graph the statements load into. |
| `label` | `"inline"` | The name the source goes by in the one error that names a source, the refusal of a source for the validation graph. A parse error names no source. |
| `trusted` | `false` | `true` says the caller vouches for the content: its terms are not checked when it loads, so an IRI that is not absolute, which the parser refuses otherwise, is taken as written. The syntax is still parsed, so text that is not in the stated format is refused either way. |

N-Quads is the one format whose statements name their graph. A statement that names a graph is loaded into it; the statements that name none go to the source's `graph`, as those of every other format do. N-Quads that names `urn:ke:validation` is refused, like a source configured to load there: that graph holds the store's validation report.

### Reading files on Node

`readSources()` of `@canonical/ke/node` reads files into sources:

```typescript
import { readSources } from "@canonical/ke/node";

const sources = [
  ...readSources({ patterns: ["ontology.ttl", "data/**/*.ttl"], cwd }),
  ...readSources({
    patterns: ["standards/**/*.ttl"],
    cwd,
    graph: "urn:pragma:standards",
  }),
];
```

| Option | Meaning |
|--------|---------|
| `patterns` | Paths and globs, relative to `cwd` or absolute. |
| `cwd` | Required: the directory relative patterns start from. |
| `format` | The format of every file. Extensions are then not read. |
| `graph` | The named graph every source loads into. |

- A pattern that holds `*`, `?` or `[` is a glob. Its matches are sorted by path. A glob that matches nothing gives no source.
- Any other pattern is the path of one file. A path that does not exist is an error that names the file.
- Patterns are read in the order given, and a file that two patterns name gives two sources.
- Each source has the file's absolute path as its `label`. None is `trusted`: a file is checked as it loads.
- Without `format`, the extension gives it, in any letter case. Any other extension is an error that names the file, and so is a directory a glob matches:

| Extension | Format |
|-----------|--------|
| `.ttl` | Turtle |
| `.nt`, `.ntriples` | N-Triples |
| `.nq`, `.nquads` | N-Quads |
| `.rdf`, `.xml`, `.rdfxml` | RDF/XML |

## In a browser

`startEngine()` of `@canonical/ke/web` starts the engine in a browser or a worker, from the WebAssembly the caller names. ke exports no copy of that file. Copy it from the Oxigraph version installed beside ke, in a script that every build and every start of the site runs first. The file and the JavaScript that starts it must come from one version, and an install can move Oxigraph while ke stays the same, so a copy made once and kept can stop matching:

```javascript
import { copyFileSync } from "node:fs";
import { createRequire } from "node:module";

const ke = import.meta.resolve("@canonical/ke/web");
copyFileSync(
  createRequire(ke).resolve("oxigraph/web_bg.wasm"),
  "public/oxigraph.wasm",
);
```

Then start the engine from it, and give the store its text:

```typescript
import { createStore } from "@canonical/ke";
import { startEngine } from "@canonical/ke/web";

const engine = await startEngine("/oxigraph.wasm");
const response = await fetch("/ontology.ttl");
const store = await createStore({
  engine,
  sources: [{ content: await response.text() }],
});
```

- **What it takes.** The address of the file (a string or a `URL`), a `Request`, the bytes (an `ArrayBuffer` or a view of one), or a compiled `WebAssembly.Module`, which is what a Cloudflare Worker's `.wasm` import gives. An address or a `Request` is fetched by the call that starts the engine, so pass the address itself, not `fetch()` of it. Serve the file as `application/wasm`, spelled so and with no parameter: it is then compiled while it arrives. Under another type it is read whole before it is compiled. `startEngine()` does not copy the bytes it is given.
- **It starts once.** Oxigraph keeps one WebAssembly memory for the whole module, and of two starts in flight the last to finish would replace the memory of the stores made since the first did. A call made while a start is pending shares it, its failure included, and a call made after it is done gives the engine already started: neither reads its argument.
- **After a failure.** A start that fails before Oxigraph takes the compiled file (it could not be fetched, the answer was not ok, or it could not be read or compiled), or because the file does not match Oxigraph's JavaScript, leaves no engine, so the next call starts again with its own argument. Any other failure of Oxigraph's own step is treated as one that may leave Oxigraph half-started, which cannot be undone. A failure to instantiate the file is among them, although it leaves Oxigraph not started, because `startEngine()` does not tell these failures apart. Every later call then rejects with that same error, and the page or the worker must be loaded again.
- **When it fails.** The message says what kind of input was given (an address, a `Request`, bytes or a module), never the address itself, which can hold a secret and which the caller has, and says which step failed. The file could not be fetched. The answer was not ok, and the message gives its status. The answer could not be read. It could not be compiled as WebAssembly: it may be a page in place of the file, an incomplete download, or a host that forbids compiling WebAssembly, as a Cloudflare Worker does, which takes the module its `.wasm` import gives. It does not match the JavaScript that starts it, as a file from another Oxigraph version does not: copy `web_bg.wasm` again from the Oxigraph installed beside ke. Or Oxigraph could not start it. What the step failed with is the error's `cause`, and the message gives its text for the last three; a compile error is the JavaScript engine's own and can quote the first bytes of the file. A `data:` address is the file itself, so the first bytes it holds can reach the message that way. When the file could not be fetched or read, the message leaves that text on the `cause`: it is the platform's own error, which may hold the address as it was given, query and credentials included.
- **What it does not take.** Code without types can pass something else, such as a `Response` or `fetch()` of the file. The call that starts the engine rejects with a message that names what is taken, and leaves no engine, so the next call starts again. A call that shares a start or comes after one does not read its argument, so it does not reject.
- **Types.** The signature names types of the platform, so a TypeScript project that imports `@canonical/ke/web` needs the `dom` or the `webworker` library in its `lib`.

## Prefixes

SPARQL queries require full IRIs by default: `<https://ds.canonical.com/UIBlock>`. Prefixes shorten that to `ds:UIBlock`.

Register namespace prefixes once at store creation. They are prepended as `PREFIX` declarations to every query automatically:

```typescript
const store = await createStore({
  engine,
  sources: [{ content: turtleText }],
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

### The type of a result

`store.query()` returns one of the three, and `type` tells which:

```typescript
const result = await store.query(sparql`ASK { ?s ?p ?o }`);
if (result.type === "ask") console.log(result.result);
```

The compiler does not read the text of a tagged template. Name the query's form to get its result type at once:

```typescript
const { bindings } = await store.query(
  sparql<"SELECT">`SELECT ?x WHERE { ?x ?p ?o }`
);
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

## Serializing a store

A store hands its content over as text, and another store loads that text as a source. `store.serialize()` returns the quads as N-Quads, the format that keeps the named graphs:

```typescript
const nquads = store.serialize();
// Keep it wherever suits: a file, a bundle, a response body.

const copy = await createStore({
  engine,
  sources: [{ content: nquads, format: "nquads" }],
});
```

ke reads and writes no file for the text: where it lives is the caller's choice. Parsing large Turtle datasets on every boot is slow, so a caller that boots often keeps the text beside its sources and makes the store from it. The text leaves out the validation report the store wrote, so a store made from it runs its own validation. Blank nodes get new labels at every load, so the texts of two stores over the same data differ in those labels.

What a store made from checked sources serializes loads as it is. A store made from trusted content holds whatever that content held, an IRI that is not absolute for one, and so does its text: loading it takes `trusted: true`. ke computes and compares no checksum. A caller that keeps the text and wants to trust it keeps a checksum of its own beside it, and passes `trusted` only when the two match:

```typescript
import { createHash } from "node:crypto";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

const copy = await createStore({
  engine,
  sources: [
    { content: nquads, format: "nquads", trusted: sha256(nquads) === stored },
  ],
});
```

A checksum detects accidental corruption, not tampering: anything that can change the text can change its checksum too.

## HTTP handler

ke runs in-process by default, but the SPARQL Protocol handler at `@canonical/ke/http` exposes the store over HTTP when needed:

```typescript
import { createStore } from "@canonical/ke";
import { createSparqlHandler } from "@canonical/ke/http";

const store = await createStore({ engine, sources: [{ content: turtleText }] });
const handler = createSparqlHandler(store, { cors: true, maxQueryLength: 10_000 });

Bun.serve({ fetch: handler, port: 3030 });
```

Supports GET `?query=`, POST `application/sparql-query`, and POST form-urlencoded per the [W3C SPARQL Protocol](https://www.w3.org/TR/sparql11-protocol/).

## Named graphs

Named graphs track where data comes from. Load sources into separate graphs for provenance, then query across all of them or scope to a specific graph:

```typescript
const store = await createStore({
  engine,
  sources: [
    { content: ontologyText, graph: "urn:pragma:ontology" },
    { content: dataText, graph: "urn:pragma:data" },
    { content: standardsText, graph: "urn:pragma:standards" },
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
const store = await createStore({ engine, sources: [{ content: dataText }] });

const report = await store.validate({ shapes: [{ content: shapesText }] });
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
| `shapes` | the store itself | The shapes graph, as text: sources, like those of `createStore()`. They are loaded apart from the data. On Node, `readSources()` reads them from files. |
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

`store.describeShapes()` returns what the validator reads from the shapes, as plain data: every shape with its targets, its property shapes, its conditions, whether it is deactivated, its active constraints (component, effective severity, parameters, the shapes they refer to) and its presentation hints (`sh:name`, `sh:description`, `sh:order`, `sh:group`, `sh:defaultValue`), plus the property groups the shapes name. A group, and a shape's `group`, is known by a stable identity: a named group's IRI, a blank group's `urn:ke:group:<digest>` (a digest of what it says, never its label in the store; see Identity under [Validation modes](#validation-modes) for how digests are computed), and groups are listed named ones first by IRI, then blank ones by their labels and identities, so the same shapes describe the same way on every load. It is read by the validator's own reader under the same profile, so a consumer — a schema compiler, a form — and `validate()` agree on what is deactivated, conditional or at which severity.

A shape's severity is its own: a property shape under a node shape with `sh:severity sh:Warning` is still at `sh:Violation` unless it says otherwise, as SHACL defines. Put `sh:severity` on each property shape you mean to soften.

`describeValidationResult(result, { prefixes, lang })` puts one result into words: `{ thing, property, message }`, where `message` is the shape's `sh:message` (in `lang`, else untagged), else a sentence for the constraint component that names the thing and the property.

## Validation modes

`createStore({ validation })` decides whether the store validates itself:

| Mode | What the store does |
|------|---------------------|
| `"off"` (default) | Nothing. `store.validation` is undefined and the validation graph is empty. |
| `"report"` | When the store is made, once the sources are loaded, validates its graph against its own shapes under SHACL 1.2, keeps the run as `store.validation` and writes it into the named graph `urn:ke:validation` (`VALIDATION_GRAPH`). The data is served whatever the report says: a shape the validator cannot read, or an identity the platform cannot compute (see Identity below), makes a *failed run* — no results, `conforms: false`, and `error` saying why — never an exception. |
| `"enforce"` | Validates exactly as `"report"` does, and declares that the data may be served only when its recorded run completed with no result at `sh:Violation`. The store itself still answers every query and keeps its report, so what is broken stays readable; a consumer that serves the data reads `store.validationMode` and refuses to serve it when the run failed or has a violation. `@canonical/ke-graphql` does: it refuses every operation that reads the data, but the report, while the store does not conform. The mode promises only "no violation of the shapes loaded": it makes no field required and needs no particular graph. Warnings and infos never refuse. |

A run's `conforms` follows SHACL: under SHACL 1.2 it is false as soon as there is any result, a warning or an info included. Only results at `sh:Violation` make data invalid, so read the severities to tell a broken graph from one that only has warnings.

The validation graph holds the run in the SHACL results vocabulary: one `sh:ValidationReport` (`urn:ke:validation#report`) with `sh:conforms` and one `sh:result` per result, each a `sh:ValidationResult` with `sh:focusNode`, `sh:resultPath`, `sh:value`, `sh:sourceShape`, `sh:sourceConstraint`, `sh:sourceConstraintComponent`, `sh:resultSeverity` and `sh:resultMessage`, plus `urn:ke:validation#shape`, the source shape's stable identity. A failed run carries `urn:ke:validation#error` on the report node instead of results. About nine triples per result.

- **Where it lives.** The validation graph is part of the default graph, like every graph of the store, so a query reads results beside the data with or without `GRAPH <urn:ke:validation>`, and no other query pays for it. It also means a query over "everything" sees the report: `?x a ?class` counts `sh:ValidationReport` and `sh:ValidationResult`, and `COUNT(*)` counts its triples. To read the data only, exclude the graph on the subject you count, `FILTER NOT EXISTS { GRAPH <urn:ke:validation> { ?x ?anyP ?anyO } }`; the graph's name is exported as `VALIDATION_GRAPH`, and its subjects are IRIs under `urn:ke:validation#` plus the blank nodes of complex result paths. `store.size` does not count the report. A source may not load into the validation graph, and the engine only ever removes triples it wrote there.
- **No run reads it.** The recorded run, when the store is made, validates a graph that holds no report yet. `store.validate()`, with or without `shapes` or `focus`, takes the report's quads out of the store and puts the same quads back around the reads and the queries of the validation, which are synchronous: no other code, so no query, runs in between, and nothing can see the report missing. The identities of the shapes, which are computed asynchronously, come after, with the report back in place. So no run ever sees a report as data, shapes, focus nodes or values, and two runs on the same data give the same results.
- **When it changes.** Never: the run is recorded once, when the store is made, and the store does not change afterwards. Data that changed is a new store, with its own run. With validation off, the engine writes nothing. `store.serialize()` never writes the report.
- **Identity.** A result is an IRI, `urn:ke:validation#result-<digest>`, minted from the fields that tell results apart with blank nodes left out, so the same data gives the same triples and a result keeps its IRI from one store to the next and while other results come and go; `ValidationResult.id` carries it. A shape's identity is its IRI, or for a blank-node shape `urn:ke:shape:<digest>`, a digest of its parents' identities, path, targets, constraints, messages and hints, each sorted: the same on every load whatever the order of the triples, and different as soon as anything the shape says changes. `sh:sourceShape` still points at the real node (a blank-node label is stable within one load only); group by `urn:ke:validation#shape` across loads. Each digest, a blank group's too, is the first 32 hexadecimal digits of a SHA-256 digest that the platform's Web Crypto computes (`crypto.subtle.digest`). A browser gives `crypto.subtle` only to a secure context, a page served over HTTPS or from localhost. On any other page, when there is such an id to compute, a store made with `validation` set records a failed run, and `validate()` and `describeShapes()` reject; the error names `crypto.subtle` and the secure context.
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
| Test files | 62 (unit + integration) |
| Environment | Node (vitest) |
| Coverage | 100% enforced (statements, branches, functions, lines) |
| Posture | Enforced |
| Visual regression | Not applicable (no UI) |

ke provides test utilities at `@canonical/ke/testing`, an experimental subpath built with the package:

```typescript
import {
  createTestStore,
  expectSelect,
  registerMatchers,
} from "@canonical/ke/testing";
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

  expect(expectSelect(result)).toContainBinding("name", "Button");
  cleanup();
});
```

`cleanup()` releases the store and removes the temp files it was loaded from: call it last, once nothing reads the store (see [Releasing a store](#releasing-a-store)).

## API summary

| Export | Description |
|--------|-------------|
| `createStore(config)` | Create a store on an engine, from RDF text (sole entry point) |
| `` sparql`...` `` | Tagged template for safe SPARQL construction |
| `createNamespace(iri)` | Create a typed URI constructor |
| `escapeSparqlValue(v)` | Escape a value for SPARQL interpolation |
| `escapeSparqlURI(uri)` | Wrap a URI in angle brackets |
| `markAsURI(str)` | Mark a string as a URI at runtime |
| `store.serialize()` | The store's quads as N-Quads, without its validation report: a source of format `"nquads"` loads the text |
| `store.validate(options)` | Validate the store against SHACL shapes |
| `store.describeShapes(options)` | Describe the store's SHACL shapes as data |
| `store.validation` | The recorded run, under `validation: "report"` or `"enforce"`; frozen |
| `store.validationMode` | How the store validates itself |
| `store[Symbol.dispose]()` | Release the store: free its memory at once. A `using` declaration calls it at the end of its block |
| `Engine`, `Source` | What `createStore()` takes: the engine, opaque, and RDF text |
| `Store`, `StoreMembers`, `StoreValidation` | The type of a store: what every store has (`StoreMembers`) and the validation mode with the run that goes with it (`StoreValidation`) |
| `describeValidationResult(result, options)` | Put a validation result into words |
| `VALIDATION_GRAPH` | The named graph that holds the recorded run |
| `DEFINITIONS_GRAPH` | The named graph to load definitions (ontologies, shapes) into. A shape described there is validated as described there: data can add shapes, never alter, deactivate, condition or default one of these. A Turtle, N-Triples or RDF/XML source names no graph, so data writes into it only through a source configured for it or an N-Quads source whose statements name it |

### Sub-path exports

| Import path | Description |
|-------------|-------------|
| `@canonical/ke` | Core API |
| `@canonical/ke/http` | SPARQL Protocol HTTP handler |
| `@canonical/ke/node` | On Node: `loadEngine()`, the engine a store runs on, and `readSources()`, RDF files read into sources |
| `@canonical/ke/testing` | Test utilities (createTestStore, validateTurtle, matchers) |
| `@canonical/ke/web` | In a browser or a worker: `startEngine()`, the engine a store runs on |

## A store is fixed once it is made

`createStore()` reads its configuration once, sources included, before it awaits anything. Changing the configuration object afterwards, even before the promise resolves, changes nothing of the store: `store.validationMode` and `store.prefixes` are those of creation. The store, `store.prefixes` and `store.validation` with everything in it are frozen, so a write to any of them throws, and what holds the graph is private to the store, out of reach of other code. Releasing a store ends it and changes nothing it held: until then it is the store `createStore()` returned, and afterwards it answers no read of its graph (see [Releasing a store](#releasing-a-store)). `store.validation` is typed with the mode: it is a report when `store.validationMode` is `"report"` or `"enforce"` and undefined when it is `"off"`, so checking the mode is enough. A report `store.validate()` returns is a new object each time and is not frozen; the report types (`ValidationReport`, `ValidationResult`, `Term`, `ShaclPath`) are read-only for both, so code that changes a report copies it first.

## Releasing a store

A store's graph lives in Oxigraph's WebAssembly memory. `store[Symbol.dispose]()` frees it at once. A `using` declaration makes the call at the end of its block, whether the block returns or throws:

```typescript
import { createStore, type Engine, type Source } from "@canonical/ke";

async function countQuads(engine: Engine, sources: Source[]): Promise<number> {
  using store = await createStore({ engine, sources });
  return store.size;
} // the store is released here
```

A program that makes stores one after another releases each when it is done with it. A program that replaces its store when its data changes makes the new store first, then releases the one it replaces, once nothing reads it any more:

```typescript
import { createStore, type Store } from "@canonical/ke";
import { loadEngine, readSources } from "@canonical/ke/node";

const engine = await loadEngine();
const read = () =>
  readSources({ patterns: ["data/**/*.ttl"], cwd: import.meta.dirname });
let store: Store = await createStore({ engine, sources: read() });

async function refresh(): Promise<void> {
  const previous = store;
  store = await createStore({ engine, sources: read() });
  previous[Symbol.dispose]();
}
```

Releasing ends a store; it does not change it. A store is whole from the moment `createStore()` returns it until it is released, and a released store holds no other graph: `query()`, `validate()`, `describeShapes()`, `serialize()` and `size` throw an error that names the store as released and the member that was read (the three that return a promise reject with it). `prefixes`, `validationMode` and `validation` stay readable: they are plain frozen data made with the store, and they read no graph. Releasing a store twice does nothing the second time. Each member reads the graph in one synchronous step, so a release never interrupts a read: a read that began before it has finished, and one that begins after it throws.

`createStore()` releases the graph itself when it throws, and so does `store.validate({ shapes })` for the store it loads the shapes into: only a store that was returned is the caller's to release.

For the types, `Store` is a `Disposable`. TypeScript declares `Symbol.dispose` and `Disposable` in its `esnext.disposable` library, which `@types/node` includes: a project that has neither adds `"esnext.disposable"` to the `lib` of its `tsconfig.json`. Without it, TypeScript refuses `store[Symbol.dispose]()` and `using` where the project writes them, and refuses the declaration in ke's own types when the project checks them (`skipLibCheck: false`). TypeScript compiles `using` from version 5.2, and Node 24 runs it as written.

### A store that is only dropped

A store that is dropped without being released is freed by a finalizer of Oxigraph's: after the store has become unreachable, the JavaScript engine has collected it, and the event loop has turned. When the engine collects it, and whether it does, is the engine's choice. It collects as its own heap fills, and a store is small there: the weight of a store, about 16 MB for 40,000 triples, is in the WebAssembly memory. What was observed, for a loop that made stores of 40,000 triples and gave the event loop a turn after each, releasing none:

| Runtime | Observation |
|---------|-------------|
| Node 24.22 | It counts WebAssembly memory as external memory, which brings collections on. In one run of 900 stores the memory reached about 670 MB, the weight of some 40 stores, and was still rising slowly; in another, about 570 MB |
| Node 26.14 | It does not count WebAssembly memory as external memory, and collected few of the stores or none. In each of three runs the memory grew by about 15 MB a store to the 4 GB that WebAssembly memory can reach, and a `createStore()` then failed: the 268th in one run and the 602nd in another, both with `RuntimeError: unreachable`, and the 704th in the third |
| Bun 1.5.0 | In one run of 200 stores the process levelled off near 330 MB, and in one of 150 near 300 MB |

The same loop with each store released stayed flat on Node 24.22 and on Node 26.14: in one run of 700 stores on each, the process held between about 105 and 120 MB throughout, which is one store and the runtime.

WebAssembly memory never shrinks. The space a released or collected store leaves is taken by the stores made after it, and is not returned to the system: the process keeps what its stores took when the most of them were alive at once.

## Migrating from 0.53

The store takes an engine and text, and reads no file: files are read on Node, by `@canonical/ke/node`. It lost what changed it after it was made: plugins, `reload` and the file cache. `dispose()` is now `[Symbol.dispose]()`, and frees the store. On Node, the package now declares the versions it is tested on, 24 and later (`engines` in its manifest); 0.53 declared none.

| Before | Now |
|--------|-----|
| `createStore({ sources })`, which loaded Oxigraph itself | `createStore({ engine, sources })`: `engine` is required, and comes from `loadEngine()` of `@canonical/ke/node` or `startEngine()` of `@canonical/ke/web` |
| A path or a glob in `sources`, as a string or as `{ patterns, graph, format }` | `readSources({ patterns, cwd, graph, format })` of `@canonical/ke/node`, which gives the sources |
| `cwd`, and its default, the working directory | `readSources({ cwd })`, required; pass `process.cwd()` for the old default |
| `store.validate({ shapes: ["shapes.ttl"] })` | `store.validate({ shapes: readSources({ patterns: ["shapes.ttl"], cwd }) })` |
| `InlineSource`, and its `path` | `Source`, and its `label` |
| `SourceConfig`, `SourceSpec` | None: a source is text. `readSources()` takes what `SourceConfig` held |
| A file that does not exist was skipped | `readSources()` throws, and names the file |
| A file with an unknown extension was read as Turtle | `readSources()` throws, and names the file; give it `format: "turtle"` |
| `plugins`, `definePlugin`, `Plugin`, `PluginContext`, `store.api()` | Run the code after `createStore()` returns, with the store it returned |
| `@canonical/ke/plugins/stats` (`statsPlugin`, `StatsApi`, `ClassCount`, `STATS_GRAPH`) | A SPARQL `COUNT` grouped by class, through `store.query()` |
| `store.reload()`, `ReloadOptions` | Call `createStore()` again, then release the store it replaces with `previous[Symbol.dispose]()`: different data is a different store (see [Releasing a store](#releasing-a-store)) |
| `cache: path` | `store.serialize()`, kept where the caller likes, and loaded as `{ content, format: "nquads" }`; add `trusted: true` when the caller's own checksum of the text matches |
| `store.dispose()` | `store[Symbol.dispose]()`, or declare the store with `using`. It frees the store's memory, which `dispose()` did not, and the store answers no read of its graph afterwards (see [Releasing a store](#releasing-a-store)) |
| `ResolvedSource` | None: it was the argument of a plugin hook |
| `store.validation` checked for undefined after checking the mode | Check `store.validationMode` alone: `Store` is a union type that ties the two, so it can no longer be extended or implemented as an interface. `StoreMembers` is the interface of what every store has, and `StoreValidation` the union of the mode and its run |
| A write to a `ValidationReport`, a `ValidationResult`, a `Term` or a `ShaclPath` | Copy it first (`[...report.results]`): their members are read-only |
| `plugins` and `cache` of `createTestStore()` | None |

## Trade-offs

ke uses Oxigraph compiled to WASM. This means the store runs wherever WebAssembly does---Node, Bun, browsers, workers---without native dependencies. The trade-off is a WASM binary of about 4 MB to load, or to serve to a browser, and Oxigraph's SPARQL coverage, which implements SPARQL 1.1 Query but not SPARQL 1.1 Update (no INSERT/DELETE). A store does not change once it is made: different data is a different store.

## Development

```bash
bun run test            # the tests, with coverage gates
bun run check           # biome + tsc + webarchitect
bun run record:surface  # re-records surface/ from the sources
```

`surface/` holds the recorded public surface: one text file for each entry of the `exports` map (`root.txt` for `@canonical/ke`, `http.txt`, `node.txt`, `testing.txt`, `web.txt`), listing every exported name with the text of its declarations. A name whose re-export or import carries `type` is listed as `type <name>`. A module exported as a namespace (`export * as ns`) is listed as its exports, each named `ns.<member>`. An entry cannot re-export from another package, whether one name or all of them (`export * from "<package>"`): a signature declared outside this package cannot be listed, so the test fails with an error that names the export or the module.

`bun run test` compares the files of `surface/` with the declarations the compiler emits from the current sources. It fails when a file is absent, differs, or matches no entry, and it never writes one. When a change to the surface is intended, run `bun run record:surface` and commit the difference with the change, so that the review shows every name and signature that moved.

`surface/unexported-types.txt` lists each declaration that an exported signature reaches and that no entry exports: the types it names, the `unique symbol` constants it uses as property keys, every export of a module it names whole (`typeof import("./x.js")`), and what those declarations name in turn. Each one has a line `<name> (<declaring file>) <- <entry>: <exported names that reach it>`, followed by the text of its declarations, so a change to its fields fails the test too. A caller can receive such a type but cannot name it. The recorded list is the state today; a new block in it fails the test like any other difference.

`surface/augmentations.txt` lists each `declare module "…"` and `declare global` block of a declaration file that an entry loads, with the text of the block. Such a block changes types outside this package for whoever imports the entry: `@canonical/ke/testing` adds the signatures of its matchers to `vitest` this way.

The scripts are in `scripts/`: `readPublicSurface.ts` reads the surface, `checkPublicSurface.ts` compares it, `recordPublicSurface.ts` writes it. They read the declarations through the compiler's programmatic entry points, which TypeScript 7 publishes only as `typescript/unstable/*`, so a compiler update can require a change to them. `@canonical/ke-graphql` runs the same scripts on itself.

`readEntryModules.ts` reads the modules an entry runs, from JavaScript the compiler emits for the purpose. A test uses it to hold that `@canonical/ke` and `@canonical/ke/http` import nothing from outside the package and do not use Node's `process`, and that `@canonical/ke/web` adds only Oxigraph's build for the web.

## Licence

LGPL-3.0
