# @canonical/ke-graphql

OWL → GraphQL compiler for the [ke](../ke) triple store. Point it at a loaded store and it reads the ontology — classes, properties, domains and ranges, `subClassOf` chains, cardinality markers, SHACL shapes — and compiles a complete, executable `GraphQLSchema`: types, interfaces, field resolvers, batched data loading, and Relay server conventions. The ontology is the schema definition; there is nothing else to maintain.

It is a compiler, not a middleware. OWL is not a database schema — a class with no instances should become an interface, an `owl:inverseOf` pair should produce one field per side rather than four, a blank-node-only class can't have a global ID. Mapping that faithfully takes semantic analysis, so the package is built like a compiler: seven passes over a typed intermediate representation, diagnostics with stable codes that never abort on the first problem, and a deterministic output you can snapshot. `docs/architecture.md` is the full design rationale.

Like ke itself, the root export is a library, not a server: schema + resolvers + local execution, nothing that knows HTTP exists. The fetch handler and GraphiQL live behind the `./http` subpath, mirroring `@canonical/ke/http`.

## Installation

```bash
bun add @canonical/ke-graphql
```

`graphql` (v17, pinned — see [Incremental delivery](#incremental-delivery-defer)) and `dataloader` come with it; `@canonical/ke` is a peer dependency.

## Quick start

The compiler reads a ke store: create the store, then compile the schema from it.

```typescript
import { createStore } from "@canonical/ke";
import { loadEngine, readSources } from "@canonical/ke/node";
import { compile } from "@canonical/ke-graphql";
import { createGraphQLHandler } from "@canonical/ke-graphql/http";

const store = await createStore({
  engine: await loadEngine(),
  sources: readSources({
    patterns: ["ontology.ttl", "data/**/*.ttl"],
    cwd: import.meta.dirname,
  }),
  prefixes: { lib: "https://example.org/library/" }, // display prefixes + the `lib:dune` lookup shorthand
});

const { schema, sdl, createContext } = await compile(store);

Bun.serve({
  port: 4000,
  fetch: createGraphQLHandler(schema, {
    graphiql: true,
    context: () => createContext(store),
  }),
});
```

Open `http://localhost:4000` and GraphiQL is talking to your ontology.

## What gets generated

Below are a small input and the schema that `compile` returns for it as `sdl`, shortened for reading.

Given a small ontology and some data:

```turtle
@prefix lib:  <https://example.org/library/> .
@prefix owl:  <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd:  <http://www.w3.org/2001/XMLSchema#> .

lib:Work a owl:Class .
lib:Book a owl:Class ; rdfs:subClassOf lib:Work .
lib:Film a owl:Class ; rdfs:subClassOf lib:Work .
lib:Author a owl:Class .
lib:Review a owl:Class .

lib:title     a owl:DatatypeProperty ; rdfs:domain lib:Work   ; rdfs:range xsd:string .
lib:pageCount a owl:DatatypeProperty ; rdfs:domain lib:Book   ; rdfs:range xsd:integer .
lib:inPrint   a owl:DatatypeProperty ; rdfs:domain lib:Book   ; rdfs:range xsd:boolean .
lib:hasAuthor a owl:ObjectProperty   ; rdfs:domain lib:Work   ; rdfs:range lib:Author ;
              owl:inverseOf lib:authored .
lib:authored  a owl:ObjectProperty   ; rdfs:domain lib:Author ; rdfs:range lib:Work .
lib:name      a owl:DatatypeProperty ; rdfs:domain lib:Author ; rdfs:range xsd:string .
lib:hasReview a owl:ObjectProperty   ; rdfs:domain lib:Work   ; rdfs:range lib:Review .
lib:rating    a owl:DatatypeProperty ; rdfs:domain lib:Review ; rdfs:range xsd:integer .
lib:comment   a owl:DatatypeProperty ; rdfs:domain lib:Review ; rdfs:range xsd:string .

lib:dune a lib:Book ;
  lib:title "Dune" ; lib:pageCount 412 ; lib:inPrint "true" ;
  lib:hasAuthor lib:herbert ;
  lib:hasReview [ a lib:Review ; lib:rating 5 ] .
lib:herbert a lib:Author ; lib:name "Frank Herbert" .
```

the compiler emits the following. Fields are reordered for reading, and the comments beside them are this page's. Left out are the descriptions, the connection, edge and `PageInfo` types, and the types behind `ontologies`, `_meta.type`, `_meta.fields`, `_meta.slots` and `validation`; `sdl` holds the full text:

```graphql
# ke-graphql · canonical SDL
# graphql-schema-spec: 1
# provider: unknown
# mode: annotated
# validated-store: false
# revision: 0
# prefixing: none

interface Node {           # identity + self-description, and nothing else
  uri: ID!
  _meta: EntityMeta!
}

type EntityMeta {          # every generic answer lives here, off the data surface
  curie: String!                         # DISPLAY form of uri ("lib:dune") — never an identity
  title(lang: String = "en"): String!    # TOTAL — never null, always renderable
  label(lang: String = "en"): String
  comment(lang: String = "en"): String
  definition(lang: String = "en"): String
  type: OntologyClass!
  field(name: String!): ClassProperty
  fields: [ClassProperty!]!
  slots: EntitySlots!                    # the same eight questions, answered for every node
  violations(severity: Severity): [ValidationResult!]  # null when the store does not validate itself
}

interface Work implements Node {
  uri: ID!
  _meta: EntityMeta!
  title: String
  authors(first: Int, after: String, last: Int, before: String): AuthorConnection!
  reviews: [Review!]!
}

type Book implements Node & Work {
  uri: ID!                 # the absolute IRI: "https://example.org/library/dune"
  _meta: EntityMeta!
  title: String
  pageCount: Int
  inPrint: Boolean         # data stores "true" as a string — the resolver coerces
  authors(first: Int, after: String, last: Int, before: String): AuthorConnection!
  reviews: [Review!]!      # plain list — Review instances are blank nodes
}

type Film implements Node & Work {
  uri: ID!
  _meta: EntityMeta!
  title: String
  authors(first: Int, after: String, last: Int, before: String): AuthorConnection!
  reviews: [Review!]!
}

type Author implements Node {
  uri: ID!
  _meta: EntityMeta!
  name: String
  authoreds(first: Int, after: String, last: Int, before: String): WorkConnection!
}

type Review {              # embeddable: no Node, no uri — it lives inside its parent
  _meta: EntityMeta!       # …but it still knows its own class
  rating: Int
  comment: String
}

type Query {
  node(id: ID!): Node
  book(uri: String!): Book
  books(first: Int, after: String, last: Int, before: String): BookConnection!
  author(uri: String!): Author
  authors(first: Int, after: String, last: Int, before: String): AuthorConnection!
  film(uri: String!): Film
  films(first: Int, after: String, last: Int, before: String): FilmConnection!
  ontologies: [Ontology!]!
  ontology(prefix: String!): Ontology
  ontologyClass(uri: String!): OntologyClass
  ontologyProperty(uri: String!): OntologyProperty
  search(text: String!, first: Int, after: String, lang: String = "en"): NodeConnection!
  validation: ValidationReport           # null when the store does not validate itself
}
```

Reading the output back against the input shows most of the compiler's rules at once:

- **`Work` became an interface.** It has subclasses and no direct instances, so it's abstract — and because all of its concrete implementors are full entities, the interface itself implements `Node`, which is what lets Relay refetch a fragment written against `Work`. (A class with subclasses *and* direct instances of its own stays a concrete type and earns a `V016` warning: a supertype-typed field can't surface its subclasses' fields. Force it abstract with `{ abstract: true }` when it has no direct instances; the interface-plus-companion-type alternative is a deferred option.)
- **`hasAuthor` became `authors`.** Field names strip a leading `has`/`is` verb; list fields are pluralized (`category → categories`, `child → children` — the pluralizer knows the irregulars). Each concrete class gets a lookup and a listing on `Query`, named from the type name with a leading run of capitals lower-cased as one word (`Book → book`/`books`, `SKU → sku`/`skus`, `HTTPServer → httpServer`); a class name ending in `s` takes `es` in its listing (`Status → status`/`statuses`). A plural the rule makes awkward is fixed by renaming the type with a `graphqlName` mapping: `{ "lib:Series": { graphqlName: "SeriesEntry" } }` gives `seriesEntry`/`seriesEntries` instead of `series`/`serieses`. Two classes whose names differ only in the casing of an acronym (`SKU` and `Sku`) claim the same root names and refuse the compile with `W001`; a `graphqlName` mapping on one of them resolves it.
- **`reviews` is a plain list while `authors` is a connection.** `Review` instances are blank nodes: no URI means no global ID, no cursor, no standalone resolution. The compiler marks such classes *embeddable* and resolves them inline from the parent's own triples. Everything URI-addressable gets a paginated Relay connection instead. An embeddable still carries `_meta`, because knowing your own class is a fact about the class, not about identity — and it means a class with zero properties of its own still compiles.
- **One field per side of the inverse pair, and direction doesn't matter.** `hasAuthor`/`authored` produce `Book.authors` and `Author.authoreds` — never the duplicates. At resolution time each side takes the union of forward and reverse assertions, so data written in either direction answers identically from both ends.
- **`inPrint: Boolean` works even though the data says `"true"`.** Real-world TTL stores booleans as strings; the resolver coerces (`"true"/"false"/"1"/"0"`) and reports anything else through the runtime-warning channel instead of crashing the response.
- **Identity is the absolute IRI**, not an opaque token and not a prefixed form. `uri: ID!` on every node, `node(id: "https://example.org/library/dune")`, the loader keys, and the connection cursors are all the same string — one currency, so an `after:` cursor can never quietly miss. The prefixed form survives in exactly two places, neither of them identity-bearing: the singular `book(uri: "lib:dune")` lookup ARGUMENT, as a typing convenience, and `_meta.curie`, the DISPLAY form — a string to render, never to store, send back, or compare. `toPrefixed` is exported so a consumer can compute it themselves too.
- **Everything generic moved behind `_meta`.** `title`/`label`/`comment`/`definition` are `EntityMeta` fields with a `lang` argument, so the whole data surface — every field name except `uri` and `_meta` — belongs to your ontology. `title` is total: it falls through label, then any-language literal, then the IRI local name, so a lens always has something to render.

About `authoreds` — that's the pluralizer being mechanically right and ergonomically wrong. Which brings us to:

## Annotation-driven binding: the `graphql:` vocabulary

The primary transport for projection intent is the ontology itself. Seventeen annotation terms — declared on the class or property they describe and captured by the extractor from any loaded source — bind the same knobs the config once carried, so every consumer of an ontology resolves it identically:

```turtle
@prefix graphql: <https://pragma.canonical.com/graphql#> .

lib:Book     graphql:name "Publication" ;         # verbatim type name
             graphql:expose true ;                # allowlist member under mode: "explicit"
             graphql:titleFrom lib:heading .      # _meta.title reads lib:heading first
lib:authored graphql:name "works" .               # verbatim field name — never pluralized/prefixed
lib:hasPublisher graphql:singular true .          # cardinality without owl/SHACL markers
lib:title    graphql:nonNull true ;               # promote to String!
             graphql:searchable true .            # search-index membership (IR capture only — see below)
lib:cites    graphql:inverse lib:citedBy .        # declared pair, same semantics as owl:inverseOf
lib:Annotation graphql:embeddable true .          # force embedded shape
<https://example.org/library/> graphql:prefix "lib" .  # namespace prefix, ahead of the registered map
```

> Declare the prefix exactly as above. The extractor matches annotation terms by namespace: assertions under any other IRI — including near-misses like an `http://` form — are ignored without a diagnostic.

The class-side terms are `name`, `abstract`, `embeddable`, `expose`, the four descriptive sources `titleFrom`/`labelFrom`/`commentFrom`/`definitionFrom`, and the four slot sources `locationFrom`/`parentFrom`/`statusFrom`/`versionFrom` (all eight: nearest ancestor wins — annotate a root class to cover its tree); the property-side terms are `name`, `singular`, `nonNull`, `inverse`, `searchable`; `prefix` targets the namespace or ontology subject. `searchable` is **IR capture only** in this release: it is validated and carried on `OntologyIR.graphql`, and no schema surface reads it — `search` matches labels and descriptions whatever it says, and no connection or `OntologyProperty` field reads it — so the emitted SDL is byte-identical with or without it. Annotate for it if you are modelling ahead; expect no behavior from it yet. Validation is loud and never tiebreaks: conflicting values are a fatal `A001`, foreign targets (`rdfs:label`, an absent vocabulary, a typo) a fatal `A002`, malformed values a fatal `A003`; an unrecognized local name or inapplicable target is ignored with `A004`. Under `mode: "auto"` the annotations are deliberately not consulted (`A006`) — the escape hatch that compiles even a broken annotation set.

## Custom mappings (config — deprecated)

Config mappings survive as the workspace-local shadow: keys are full IRIs or prefixed names; values override one aspect each. A config key that contradicts an annotation **wins per key** with an `A005` warning naming both values — the draft-locally workflow. Upstream the value into the ontology and delete the key when it stabilizes. (The synthetic `inverse: { graphqlName }` form stays config-only: a synthesized field has no IRI to annotate.)

```typescript
const compiled = await compile(store, {
  mappings: {
    // rename: fix the mechanical plural
    "lib:authored": { graphqlName: "works" },

    // cardinality: an object property that is singular in practice but
    // carries no owl:FunctionalProperty or SHACL marker
    "lib:hasPublisher": { singular: true },

    // synthesize an inverse field on the RANGE type when the ontology
    // declares no owl:inverseOf — no ontology change required, the
    // resolver queries the forward assertions in reverse
    "lib:cites": { inverse: { graphqlName: "citedBy" } },

    // force embeddable/abstract when the loaded data can't reveal it
    // (e.g. a blank-node-only class that happens to have zero instances
    // in this particular dataset)
    "lib:Annotation": { embeddable: true },
  },
});
```

A mapping that references nothing in the ontology produces an `M003` diagnostic rather than silently doing nothing.

TYPE names the compiler owns (`Node`, `Query`, `PageInfo`, the built-in scalars, …) are auto-resolved on collision by prefixing the namespace — a class named `lib:Node` becomes `LibNode` with an `M004` info diagnostic. Illegal GraphQL characters in local names are sanitized (`My-Class → My_Class`) with an `M002` warning.

FIELD names are never silently renamed. The compiler owns exactly two — `uri` and `_meta` — and a property mapping onto either is **dropped** with an error-severity `M005` naming the IRI and both remedies; two properties mapping to one name drop the second with `M001` naming both IRIs. A rename would break the consumer's query just as surely while hiding which IRI caused it. Fix one clash with `mappings`; `prefixing: "all"`, which namespace-prefixes every generated field name (`lib:uri` → `libUri`), fixes every `M005` at once but only those `M001`s whose two IRIs come from different namespaces — same-namespace claimants (`ex:name` and `ex:hasName`, both stripping to `name`) take the same prefix and still collide.

## Cardinality: how a property becomes singular or a list

Precedence, highest first:

1. custom mapping `{ singular }` override (the config shadow)
2. `graphql:singular` annotation on the property
3. `owl:FunctionalProperty`
4. SHACL `sh:maxCount` — per *(class, property)* pair, so the same property can be singular on one class and a list on another. Every shape on the class and its ancestors applies together (the smallest maximum wins: 1 is singular, more is a list); a shape that states no maximum leaves the default below as it is. `sh:or` branches merge to the most permissive interpretation. Only active, unconditional constraints at `sh:Violation` severity count: a warning or an info never changes a field
5. kind default: **datatype and annotation properties are singular; object properties are lists.** (Multi-valued literals are the exception in RDF practice; opt a datatype property back into a list with `graphql:singular false` or `{ singular: false }`.)

Nullability is deliberate and honest: `uri` and `_meta` are non-null, list and connection fields are non-null with empty defaults — and *everything else is nullable*, because OWL ontologies don't promise completeness. SHACL `sh:minCount` at violation severity is **recorded** (queryable as `ClassProperty.required`) but never auto-promoted to GraphQL non-null: a single missing value would take down whole responses. An ontology that knows its data promotes a field with `graphql:nonNull true`; the deprecated `nonNullOverrides: { Book: ["title"] }` config keeps working and OR-merges with it (both only ever promote).

## Shapes: what they add to the schema

The compiler reads SHACL through the knowledge engine (`store.describeShapes()`), the same reader the validator runs, so the schema and the validator agree on what is deactivated, conditional or a warning. Besides cardinality, the shapes give:

- **Types.** `sh:datatype` chooses the scalar where the ontology states no range; a single `sh:class` narrows a singular field whose range is abstract to the subclass's type. A shape the engine cannot read refuses the compile, naming the node shape, the path and the reason: a schema is never built from a partial reading of the shapes (a store that validates itself records the same shape as a failed run and keeps serving; the schema is a different concern). A shape that truly contradicts the ontology refuses the compile too: an `sh:datatype` that neither derives from the range nor is a base of it, a custom datatype followed through `owl:onDatatype` to its base (`xsd:string` on `xsd:anyURI`, `V018`; `xsd:nonNegativeInteger` on `xsd:integer` and a pattern-restricted `xsd:string` on `xsd:string` are fine; `rdf:langString` on `xsd:string` is a warning, since a tagged literal is not an `xsd:string` but labels are routinely typed so), a datatype on object values (`V018`), a class on literal values (`V019`), a minimum above a maximum (`V017`). An `sh:class` unrelated to the range by subclassing is a `V019` warning: OWL classes overlap unless declared disjoint.
- **Severity.** Only constraints at `sh:Violation` decide a type, a cardinality or `required`, and a property shape's severity is its own, never its node shape's. Where shapes on one path disagree on hints, a violation-severity shape wins, then the lower `sh:order`, then the shape's identity.
- **One value per language.** A property shaped `sh:datatype rdf:langString` with `sh:uniqueLang true` becomes `field(lang: String = "en"): String`, answering the value tagged `lang`, else the untagged one, else the least by (tag, value), so a query that names no language still gets a value.
- **Descriptions.** A field's description is the shape's `sh:description`, else the property's definition, then one line of the limits (`Pattern: ^[a-z]+$. At most 40 characters.`).
- **Field metadata.** `ClassProperty` serves `label` (`sh:name`), `description`, `order`, `group` (a `PropertyGroup` with its label and order), `defaultValue`, `minCount`, `maxCount`, `pattern`, `minLength`, `maxLength` and `oneOf` (`sh:in`, never an enum type). `_meta.fields` lists grouped fields first, by the group's `sh:order` (unordered groups after ordered ones) then its IRI; then by the field's `sh:order`; then by the property's local name. `orderClassFields(ir, classNode)`, exported, gives that order for any caller.

The engine computes the ids of blank-node shapes and groups with the platform's `crypto.subtle`, which a browser gives only to a secure context: a page served over HTTPS or from localhost. On any other page, `compile()` refuses a store that has such shapes, with an `E001` error that names `crypto.subtle`.

## The validation report

Create the store with `validation: "report"` and it validates itself when it is made. The schema serves that run — the same one the store writes into its validation graph — and serves `null` when the store does not validate. `validationReport: false` leaves the report out of the schema altogether (default `true`: a store only has a report when it was made to validate itself). Under `mode: "explicit"`, results about things the schema does not expose are neither listed nor counted, shape targets name no unexposed class and no node, a failed run's reason is withheld, and `violationFree` and `conforms` are null whenever a result is hidden, since the schema cannot vouch for what it does not show; in every other mode they are never null. A public deployment of a store that validates itself should set `validationReport: false`.

```graphql
{
  validation {
    error                    # why the run failed though the shapes were read (e.g. a
                             # SPARQL constraint reporting ?failure); null when it completed
    violationFree            # no result at sh:Violation: the data is valid
    conforms                 # SHACL's verdict: false on any warning, too
    violations: resultCount(severity: VIOLATION)
    warnings: resultCount(severity: WARNING)
    shapes { shape nodeShape targets { kind value } severity resultCount }   # what is broken
    results(first: 20, severity: VIOLATION) {
      edges { node { id focus { uri } path property { label } value severity sourceShape message } }
    }
  }
  component(uri: "ds:global.component.button") { _meta { violations { message } } }
}
```

`shape(id:)` answers one broken shape and, through its `results`, the things that break it. A result's `id` (also its cursor) is its IRI in the store's validation graph, and `sourceShape` and `shape` are the shape's stable identity (its IRI, or `urn:ke:shape:<digest>` for a blank-node shape), so a result and a shape read the same in GraphQL, in SPARQL and from one store to the next over the same data. Results are data, never GraphQL errors.

## A store that enforces its shapes

Create the store with `validation: "enforce"` and it validates exactly as under `"report"`, and the schema refuses to serve its data when the run the store recorded has a result at `sh:Violation` or could not complete. The schema is the same in every mode (the SDL is byte-identical under `"off"`, `"report"` and `"enforce"`): no field becomes non-null because a shape requires it, so a wrong answer is at worst a `null` in a nullable field, never a missing parent. What the mode promises is only "no violation of the shapes loaded"; it needs no definitions graph.

For a store it refuses, every field that reads its data answers one error, from the schema's own resolvers (so `graphql()` and `execute()` are gated too) and, before anything runs, from `executeLocal`:

```json
{ "errors": [{ "message": "The store does not conform to its shapes, so this schema does not serve it; query `validation` for the report.",
  "extensions": { "code": "STORE_NOT_CONFORMING", "reason": "violations", "violations": 1,
    "first": { "focus": "http://example.org/d2", "path": "<http://example.org/title>", "message": "A document needs a title." } } }] }
```

The fields that read data are every root field except `validation` and the ontology roots (`ontologies`, `ontology`, `ontologyClass`, `ontologyProperty`, which read the definitions compiled into the schema), and a class's `instances` (its `instanceCount` is a count frozen into the schema at compile time). A refused store still serves its report and which shapes are broken, by design; of the things the report names it serves only what identifies them (`uri`, `__typename`): the entity loader seals the data of every entity it loads from a refused store, so any other field of it, reached by any path (a result's focus, `_meta`, an object field), answers `STORE_NOT_CONFORMING`, and the loaders that find more entities refuse. What a refused store still serves all comes from the report: each result's `focusUri`, `path`, `property`, `message` and `value` (the offending value, an IRI or a data literal; messages fill `{$value}` and `{$this}`), the `violations` under `_meta`, the shapes' targets, and cursors that are result IRIs. A public deployment of a refusing store therefore serves the values that broke its shapes; `validationReport: false` hides them. Extension fields on entity types are gated like the roots, since their resolvers may read the store directly. The message names no data; `first` (or, for a failed run, `error`) rides in `extensions` only where the schema shows the report too, never under mode `"explicit"` nor with `validationReport: false`. Warnings and infos never refuse, and a store made from data free of violations is served through the same schema. At boot, `storeRefusal(store)` gives the reason as data for a server to log or a command line to print; it is undefined for a store in another mode.

## What the schema reads, and what an entity is served as

When the store loads its definitions into ke's `DEFINITIONS_GRAPH` (read the definitions files with `readSources({ patterns, cwd, graph: DEFINITIONS_GRAPH })` of `@canonical/ke/node`; the command line's packs do), the compiler reads every definition from that graph alone, in every mode: classes and subclass links, properties with their domains and ranges, inverses, datatypes, unions, `graphql:` annotations, annotation values, labels and comments, and shapes. A data file can then never change a definition nor break the compile: a definition stated outside that graph is ignored with a warning (`V021`) naming its subject, and a shape stated there still validates the store but never shapes the schema. One thing still counts the data: a class that is not declared `graphql:abstract` or `graphql:embeddable` is inferred abstract (no direct instance, some subclass) or embeddable (only blank-node instances) from the instances in the whole store, as on main: one data triple that types a node directly with a class the schema shows as an interface turns that class into a concrete type. Declare the class to make the schema independent of the data. Without a definitions graph the schema reads the whole store, as before.

The entity loader is the one place that decides what an entity is served as: every lookup, listing, object, list, inverse and union field asks for its IRI as the field's type, and answers null (or leaves it out of a list) unless the entity is an instance of that type's class or a declared subclass; a union serves a member's subclass instance as that member. `node(id:)`, the report's `focus` and a class's `instances` ask for the entity as its own type. Process-lifetime loader caches (`loaderCache: "process"`) hold one store's graph: a context made over another store gets new caches, so one schema serves several stores without mixing their graphs, whatever their validation mode.

## The second schema: `_meta` and the ontology browser

The compiler emits two connected schemas. Alongside the data types, a hand-written TBox schema exposes the ontology itself — and every generated type carries a `_meta: EntityMeta!` field bridging the two:

```graphql
{
  book(uri: "lib:dune") {
    title
    _meta {
      title                                                 # generic, total, renderable
      label(lang: "en")                                     # generic, nullable
      curie                                                 # "lib:dune" — display only
      type {                                                # the OWL class
        label definition
        superclasses { edges { node { label } } }           # nearest first, then by IRI
      }
      fields {                                              # every applicable property
        name          # what field(name:) accepts — pluralized FOR THIS class
        property { label range acceptanceCriteria }
        required      # SHACL sh:minCount at sh:Violation, for THIS class and its ancestors
        singular
        label order group { label }   # the shapes' sh:name, sh:order, sh:group
        pattern minLength maxLength oneOf minCount maxCount
        inherited     # declared on an ancestor vs Book itself
      }
    }
  }
  ontologyClass(uri: "https://example.org/library/Work") {
    isAbstract
    subclasses { edges { node { label } } }                 # by IRI
    instances(first: 10) { edges { node { uri } } }         # TBox → ABox hop
  }
  search(text: "dune", first: 20) {                         # best match first
    edges { node { uri _meta { slots { label description { text mentions { uri } } } } } }
  }
}
```

Every TBox list is a connection paged by `first` and `after` (`Ontology.classes` and `properties`, `OntologyClass.superclasses`, `subclasses` and `properties`): 50 items when `first` is omitted, never more than 100, in an order stated on the field — superclasses nearest first and then by IRI, subclasses and a namespace's classes and properties by IRI, a class's properties in field order — so a cursor stays valid across requests.

`search(text:, first:, after:, lang:)` finds the things whose `slots.label` or `slots.description`, read in `lang`, contains the text, ignoring case: an equal label first, then a label that starts with it, a label that contains it, a description that contains it, and within each by the lower-cased label, then by IRI. The text is trimmed and literal; an empty one finds nothing. The store takes the type the entity loader serves each instance as (of its asserted concrete types, the one with the most ancestors, then the least IRI), computes from that type's chains the label and description exactly as the slots read them (the first predicate of each chain with a literal, the literal the language chooses, the local-name fallback), matches and ranks them in the contract's order, and the matches are read again through the slots before they are paged. The text reaches the query only as a string literal written by `serializeSparqlString` (its backslashes, quotes and line breaks escaped), so it is data, never syntax. Three engine limits, not rules of the contract, bound searching: a text longer than 256 characters is refused; one search ranks at most 1000 matches, the ones past it being those that rank last; and the HTTP handler accepts at most `maxSearches` `search` selections per operation (`DEFAULT_MAX_SEARCHES`, 1), since each one reads every instance's label and description. Every `lang` argument, search's included, refuses a value that is not a language tag of BCP 47's shape of at most 35 characters, as the contract states. One search costs time in proportion to the instances: about 0.7 to 1.5 s over 20,000 instances with two labels and a description each, measured on a busy machine. The engine sets no deadline per request; a server that needs one sets it around execution, as `prism serve` does with its per-request time limit.

`slots.description` answers `{ text, mentions }`. `mentions` lists the nodes the text links to: Markdown inline links (`[words](target)`, `[words](<target>)`, images included) and autolinks (`<prefix:local>`), whose target, as written or percent-decoded, is an IRI `node(id:)` resolves or a compact name of the namespace inventory. Only the first 100 links are read; each node comes once, in the order of its first link; a bare IRI or a name in running prose is not a link, so no mention is guessed.

This is what powers documentation UIs: "which fields *should* this entity have, which are required, what does good look like" — asked of the schema itself, in the same query as the data. The reflective surface reads the compiler's frozen IR, **not the store** — definitions, cardinality, sub/superclasses, `isAbstract`, even `instanceCount` (a Pass 1 statistic) — so ontology browsing answers before the TTL finishes parsing, and it can't disagree with the schema's own shape because both came from the same compilation. Two things need a live store. A class's labels are read from it in every language, since the IR keeps one label per class: `OntologyClass.label` waits for them, and so does a class's `_meta` as a whole, whichever of its fields is asked. `OntologyClass.instances` hands back real entities, so it goes through the same loaders as any data field.

## Diagnostics

The compiler collects problems instead of aborting on the first one (the `tsc` model). Every diagnostic has a stable code:

| Range | Meaning | Examples |
|---|---|---|
| `E001` | extraction/SPARQL failure | query failed, unregistered namespace (synthetic prefix assigned), blank nodes nested deeper than the loader's closure |
| `A001–A008` | `graphql:` annotation resolution + projection modes | conflicting values, never tiebroken (`A001`, error), foreign/unknown target (`A002`, error), malformed value (`A003`, error), unrecognized term or inapplicable target ignored (`A004`), config shadows an annotation — config wins (`A005`), `mode: "auto"` ignoring present annotations (`A006`, info), the `mode: "explicit"` dropped-class aggregate (`A007`, info), field omitted for an unexposed range class (`A008`) |
| `B001–B005` | build references | `subClassOf` cycle, unknown domain/range/inverse, two namespaces claiming one prefix with no declaration in play (`B005`) |
| `V001–V020` | data/ontology validation and shapes | blank-node-only class (`V001`), domainless property (`V002`), boolean-as-string (`V006`), SHACL `sh:maxCount 0` omission (`V010`), undeclared ABox predicate (`V014`), abstract mapping with direct instances (`V015`), concrete supertype flattening (`V016`), a minimum above a maximum (`V017`, error), an `sh:datatype` (`V018`, error) or `sh:class` (`V019`, error) that contradicts the range, a narrowing the field's type cannot express (`V020`) |
| `M001–M006` | naming | duplicate type or field name, later claimant dropped (`M001`, error), illegal class local name sanitized (`M002`), unknown mapping (`M003`), auto-resolved type collision (`M004`), property claims a structural field name and is dropped (`M005`, error), one union name minted with different member sets (`M006`, error) |
| `X002–X003` | union emission | named / synthesized union created |
| `W001` | Relay wiring | two root query fields claim one name, later field dropped (error) |
| `C001–C003` | composition | extension targets unknown type, extension field conflict (incl. a generated root field colliding with a TBox root field), `validateSchema` failure |

**Any error-severity diagnostic refuses the compile** — `compile()` throws `CompilationError` carrying the complete diagnostic list. A schema minus silently dropped fields must never be served, so a boot dies loudly instead. Warnings and infos surface in `result.diagnostics` while the schema builds; the consumer chooses its policy for those.

## Compile options

```typescript
await compile(store, {
  mappings,                          // DEPRECATED — CustomMappings (above); config wins per key with A005
  extensions,                        // consumer fields — object or factory form (below)
  relay: true,                       // Node/uri/_meta/connections/root queries (default true)
  incremental: false,                // add @defer/@stream directives (below)
  nonNullOverrides: { Book: ["title"] },  // DEPRECATED — prefer graphql:nonNull (OR-merged)
  prefixing: "none",                 // or "all" — namespace-prefix EVERY field name
  mode: "annotated",                 // "auto" (ignore annotations) | "annotated" (bind them)
                                     // | "explicit" (graphql:expose allowlist)
  provider: "library",               // stamped into the SDL provenance header
  revision: "a1b2c3d",               // stamped into the SDL provenance header
  standardVocabFields: {             // DEPRECATED, superseded by the graphql:*From annotations:
    Category: { "http://www.w3.org/2000/01/rdf-schema#label": "label" },
  },                                 // opt-in instance-level rdfs:label/comment as ordinary fields
  validationReport: true,            // false leaves the validation report out of the schema
  loaderCache: "request",            // or "process" — see Performance
  onRuntimeWarning: (w) => log.warn(w),  // coercion failures at resolve time
});
```

`extensions`, `onRuntimeWarning`, `loaderCache` and `processCacheSize` are the run-time options (`RuntimeOptions`); the others shape the schema (`SchemaOptions`). `compileFromExtraction(artifact, options)` takes the run-time options only and reads the others from the artifact (see "Fast boot" below). The result carries the printed schema as `sdl`: write it to a file yourself where a tool such as relay-compiler reads one, and only when it is not empty, since a compile from an artifact prints none. A store does not change once it is made, so data that changed is a new store and, when its definitions changed, a new compile.

## Extensions

Domain-specific computed fields stay out of the compiler and in your code. The object form covers scalar-typed fields; the **factory form** receives the generated types, for extension fields typed as them:

```typescript
import { compile, type SchemaExtensionsInput } from "@canonical/ke-graphql";
import { GraphQLList, GraphQLNonNull, GraphQLString } from "graphql";

// `store`, `formatCitation`, `SearchHitType` and `searchIndex` are your own.

const extensions: SchemaExtensionsInput = (types) => ({
  Book: {
    citation: {
      type: GraphQLString,
      resolve: (book) => formatCitation(book),       // book is an EntityValue
    },
  },
  Query: {
    fullText: {
      type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(SearchHitType))),
      args: { query: { type: new GraphQLNonNull(GraphQLString) } },
      resolve: (_source, args) => searchIndex.search(args.query),
    },
  },
});

await compile(store, { extensions });
```

Extensions are validated at composition: an unknown type name is `C001`, a clash with a generated field is `C002` — both fatal, both reported together. Extension resolvers receive the `CompilerContext` (the loaders, the name map, the store escape hatch) and may stash their own state on it.

## Serving over HTTP

```typescript
import { createGraphQLHandler } from "@canonical/ke-graphql/http";

// `schema` and `createContext` come from `await compile(store)`. The complexity
// rule and its `estimators`, `manifest`, `redact` and `metrics` are your own.
const handler = createGraphQLHandler(schema, {
  context: (request) => createContext(store),   // fresh DataLoaders per request
  graphiql: true,            // GET + Accept: text/html → GraphiQL (dev default)
  cors: true,
  introspection: true,       // default: dev on, production off
  maxDepth: 12,              // built-in depth limit (default 20; 0 disables)
  validationRules: [         // add your own rules on top (e.g. cost analysis)
    createComplexityRule({ maximumComplexity: 1000, estimators }),
  ],
  persistedQueries: {        // strongest hardening: only build-time queries execute
    get: (hash) => manifest[hash] ?? null,
    allowArbitraryQueries: false,
  },
  hideFieldSuggestions: true,   // no "Did you mean…?" schema enumeration (prod default)
  maskErrors: true,             // generic message for internal errors (prod default)
  formatError: (e) => redact(e),
  onOperation: ({ operation, duration, errors }) => metrics.record({ operation, duration, errors }),
});

Bun.serve({ fetch: handler });   // or compose with other handlers by pathname
```

The handler is a plain `(Request) => Promise<Response>` — no framework, same composition pattern as `createSparqlHandler`. It implements GraphQL-over-HTTP (GET with query param, POST JSON, persisted-query extension), answers CORS preflight, honors `Accept` q-values, and serves nothing it wasn't asked to: the handler provides *seams*, the consumer provides *policy*. Build the persisted manifest from your client's compiled operations with `createPersistedManifest(operationTexts)` (SHA-256, the Relay/Apollo convention).

**Built-in hardening defaults.** On top of those seams, the package ships a baseline production posture from its `hardening` domain (all named, exported, and tunable — never magic numbers buried in a resolver): every connection is page-size-clamped (`DEFAULT_PAGE_SIZE` 50, `MAX_PAGE_SIZE` 100), so a list is never unbounded and a client can't demand an oversized page; queries nested deeper than `maxDepth` (default `DEFAULT_MAX_QUERY_DEPTH`, 20) are rejected, bounding the recursion that cyclic types otherwise allow; an operation selecting `search` more than `maxSearches` times (default `DEFAULT_MAX_SEARCHES`, 1; 0 disables) is rejected, since each search reads every instance's label and description; IRIs that would break out of a SPARQL `IRIREF` are dropped before interpolation, so a crafted `node(id:)` resolves to `null` rather than injected SPARQL; a request body is checked before it is parsed or run: a POST that is not `application/json` answers 415, a body above `maxBodyBytes` (default 1 MiB) answers 413, and a malformed body (`query` or `operationName` not a string, `variables` or `extensions` not an object, in a POST or a GET) answers 400 with one error naming the member; and in production (`maskErrors`, default on) an unexpected internal error is returned as a generic message — store and SPARQL internals never reach the client, while deliberate validation/argument errors pass through. `loaderCache: "process"` uses bounded LRU caches (next section) so ID enumeration can't exhaust memory.

GraphiQL's assets load as version-pinned UMD bundles from unpkg; air-gapped deployments supply their own page through the `graphiqlHtml` option.

## Incremental delivery (`@defer`)

`incremental: true` on the compile adds the `@defer`/`@stream` directives (graphql v17 doesn't define them by default), and `incremental: true` on the handler streams deferred payloads as `multipart/mixed` to clients that accept it — everyone else gets a single, complete, drained-and-merged JSON response. Correctness can't be lost to a transport mismatch, only streaming.

One ecosystem wrinkle this package absorbs for you: graphql v17 emits the 2023 incremental payload format (`pending`/`incremental`/`completed`), while Relay's network layer still consumes the legacy shape (`path`/`label` per payload, `is_final`). `adaptToRelayPayloads` translates between them — used in-process for SSR and by the handler's `incrementalFormat: "relay-legacy"` option. It takes whatever `executeLocal` returns: a plain result yields exactly one payload, a deferred one several, and the last one is marked `is_final`. An incremental result holds the operation it answers as its `operation` member, which the adapter reads; a copy of the result made with a spread keeps it, and a result without it does not type-check. A deferred fragment yields one payload, at its own path, with all the data delivered so far at that path: graphql leaves out what an earlier payload said, and Relay would lose fields that way ([what a deferred payload holds](#what-a-deferred-payload-holds)). Its payloads are plain data: each `GraphQLError` is yielded as the object its `toJSON()` returns, so the clone that `structuredClone` or `postMessage` makes of a payload is equal to it in content, unless a resolver of your own put something that cannot be cloned, such as a function, in its value or in the `extensions` of its error. The objects in `data` have no prototype, as graphql builds its results with `Object.create(null)`. As observed, relay-runtime 21.0.1 accepts them and relay-runtime 18.2.0 failed on them with `hasOwnProperty is not a function`; no other version was tried. An application whose Relay fails so copies each payload in its own fetch function, for example with `structuredClone`, whose clone has prototypes. This is also why `graphql` is **pinned exactly**: the adapter is coupled to the pinned version's payload format, and upgrades should be deliberate, snapshot-diffed events.

### What a deferred payload holds

An incremental result yields the initial payload, then one payload per streamed item and one per deferred fragment. graphql v17 sends each field once: it leaves out of a deferred fragment whatever an earlier payload held, and gives a nested object that is only completed at a deeper path. Relay reads each payload on its own, at the fragment's path, and takes a field that is missing for one the server did not send; it can then drop the fields beside it without an error. So `adaptToRelayPayloads` repeats: the payload of a fragment holds everything delivered so far at the fragment's path, not only what is new.

- **Order.** Nothing waits: the initial payload does not wait for a deferred fragment, nor a finished fragment for another.
- **Size.** A payload grows by what was already delivered at its path. A fragment on a list item repeats that item, and only that item; a fragment on the root repeats the whole result, and several of them repeat it as many times, those that add nothing included. Put `@defer` on the smallest object that needs it. The adapter keeps the whole result until the stream ends, and its time grows with the length of a list, not with its square.
- **Errors.** An error is yielded with the fragment graphql names for it. That is one fragment, unless a field that several fragments share fails and cannot be null: each of them fails, and each yields the error. A field that failed is left out of the payloads that follow the error, since Relay would drop the error it keeps for the field on reading the field again. The field is found by the `path` of the error: a `formatError` that removes the path leaves the field in. A list item that an error emptied stays, as `null`, since the items after it would change places without it.
- **Fragments that add nothing.** graphql does not announce a fragment whose every field an earlier payload already held. `adaptToRelayPayloads` finds it in the `operation` member of the result and gives it a payload too, as soon as what is around it is delivered, which is the fragment it is in, the streamed item it is on, or else the initial payload: Relay fills a `@connection` that the fragment declares, and applies a fragment deferred inside it, only on a payload of its own. The fragment is found where its type condition holds. On an interface or a union that is read from the `__typename` the operation asks for, which relay-compiler always adds, under any alias that is not also the key of another field there; without one, a fragment on a narrower type gets no payload. Fragments are told apart by label and path, so two without a label on the same object count as one: when either adds nothing, the two get one payload. relay-compiler labels every deferred fragment. An operation that passes arguments to fragments, an experiment of graphql's parser, has only the fragments graphql announces. When no deferred fragment of the operation adds anything and nothing is streamed, graphql answers a plain result, and so there is one payload.
- **Null items of a stream.** A streamed item that is null, or that an error emptied, is a payload whose `data` is null. relay-runtime 21 rejects the operation on such a payload (`No data returned for operation`). Only when it is the last payload and has no error does Relay skip it instead, and the item is then missing from the list. A null item that comes with the initial payload is read as null. Put `@stream` only on a list that holds no null item.
- **Local changes.** Relay writes a repeated field again, so a change made to that field in the Relay store between the two payloads is overwritten.
- **Sharing.** A payload is never changed after it is yielded. Two payloads can share an object, so read them and do not change them.

Over HTTP this concerns `incrementalFormat: "relay-legacy"` only. The parts of `"graphql17"` are graphql's own, and the merged answer is the same whole result.

## Executing without a server

The compiled schema is a value and `graphql(schema, query, context)` is a function call — every serving mode is a thin shell over it:

```typescript
import { executeLocal, extractStatic } from "@canonical/ke-graphql";

// In-process (SSR prefetch, tests, scripts) — no HTTP, no serialization.
// One context per render pass: DataLoaders batch across every concurrent
// Relay query in the same render.
const answer = await executeLocal({
  schema,
  source: `{ books(first: 24) { edges { node { title } } } }`,
  contextValue: createContext(store),
});

// Build time (static sites, CDN): run the site's whole query set once,
// ship the results as JSON. uri-typed variables are enumerated against
// the store's own instance inventory; anything non-enumerable
// (pagination cursors) fails loudly instead of shipping partial data.
// `mapped` is what compile() returns beside the schema.
const artifacts = await extractStatic({
  schema, mapped, context: createContext(store),
  queries: [
    { name: "AllBooks", text: "{ books(first: 500) { edges { node { uri title } } } }" },
    { name: "BookPage",
      text: "query($uri: String!) { book(uri: $uri) { title authors(first: 10) { edges { node { name } } } } }",
      variables: { uri: "String!" } },
  ],
});
```

### Cancelling an execution

`executeLocal` takes an `abortSignal`, which cancels the execution. The result does not hold the signal. `adaptToRelayPayloads` and `mergeIncremental` refuse the stream of an aborted execution without it; given the same signal, as `{ signal }`, the adapter yields no payload once it aborts. Test `signal.aborted`, not the error class: how an aborted call settles depends on when the signal aborts.

```typescript
const controller = new AbortController();
try {
  const result = await executeLocal({
    schema,
    source,
    contextValue: createContext(store),
    abortSignal: controller.signal,
  });
  // use the result
} catch (error) {
  if (!controller.signal.aborted) {
    throw error; // a failure, not a cancellation
  }
}
```

| The signal aborts | What the caller observes |
|---|---|
| before graphql starts | the promise rejects with `signal.reason` (by default a `DOMException` named `AbortError`); no loader is called |
| while graphql executes | the promise rejects with graphql's `AbortedGraphQLExecutionError`, whose `cause` is `signal.reason`; loader calls that graphql had already reached may still follow and read the store |
| after the initial result of a deferred operation | graphql ends the stream: a `subsequentResults.next()` that is waiting, or called at once, rejects with `signal.reason`; one called later resolves as done, with no payload whose `hasNext` is `false` before it; a stream nobody reads rejects nothing |
| after the last payload | nothing |

graphql ends every complete stream with a payload whose `hasNext` is `false`, and ends the stream of an aborted execution, or one closed with `return()`, without it. A caller that reads `subsequentResults` itself therefore takes a stream that ends without that payload as cut short, whatever the signal says.

What runs before graphql's executor is not cancelled. A document that fails to parse or to validate, and a store that enforces its shapes and is refused, answer their errors result even when the signal is already aborted. The wait for a lazy `Promise<Store>` lasts until that promise settles; the call then rejects with `signal.reason`. Over a store that enforces its shapes and conforms, `executeLocal` drains the deferred payloads itself, so an abort during that drain rejects its promise with `signal.reason`.

`adaptToRelayPayloads` and `mergeIncremental` make that test themselves, and need no signal for it: a stream that ends before its last payload is not answered as the whole. The merge rejects, and the adapter rejects in place of a payload with `is_final`, with an error that says ``the stream of the incremental result ended before its last payload``. Hand them the result with its stream unread: a payload the caller read from `subsequentResults` beforehand is not seen, the last payload still says `hasNext: false`, and the result passes as whole with that payload's data missing.

Only the adapter takes the signal, and it adds this. `adaptToRelayPayloads(result, { signal })` yields no payload once the signal aborts, not even one already translated: the next read rejects with `signal.reason`, for a plain result as for a deferred one; without the signal, the payloads already translated are still yielded before the read rejects. `mergeIncremental(results)` takes no signal. When the execution aborts while the merge waits for a payload, its promise rejects with `signal.reason`: that rejection is graphql's, and the adapter passes it on the same way. When the merge reads the stream after graphql has ended it, its promise rejects with the error above, so test `signal.aborted` to tell a cancellation from a failure. For both, an abort after the last payload changes nothing.

```typescript
const result = await executeLocal({ schema, source, contextValue, abortSignal: controller.signal });
for await (const payload of adaptToRelayPayloads(result, { signal: controller.signal })) {
  // no payload arrives after controller.abort()
}
```

An incremental result of graphql's own `experimentalExecuteIncrementally` has no `operation` member, so `adaptToRelayPayloads` refuses it at compile time. Add the member from the arguments the executor was given (its type is `ExecutedOperation`); `mergeIncremental` reads no operation and takes the result as it is:

```typescript
const operation = { schema, document, variableValues, operationName };
const results = await experimentalExecuteIncrementally({ ...operation, contextValue });
if ("initialResult" in results) {
  for await (const payload of adaptToRelayPayloads({ ...results, operation })) {
    // each deferred fragment has its payload, announced by graphql or not
  }
}
```

The member must be the very arguments the executor was given. The first read throws, before any payload, when an incremental result has no `operation` or when graphql refuses the one it has: a required variable without a value, no `operationName` for a document that holds several operations, a name the document does not hold. Values that differ from those executed and are still valid cannot be detected: with `@defer(if: $on)`, `on: false` in the member where the execution had `on: true` leaves out a payload, with no error.

### A fetch function for Relay

This package ships no Relay code and does not depend on `relay-runtime`. The function that puts a compiled schema behind a Relay network is application code, a few lines over `executeLocal` and `adaptToRelayPayloads`:

```typescript
import {
  adaptToRelayPayloads,
  type CompilerContext,
  executeLocal,
} from "@canonical/ke-graphql";
import type { GraphQLSchema } from "graphql";
import {
  type FetchFunction,
  type GraphQLResponse,
  Observable,
} from "relay-runtime";

/**
 * The fetch function of a Relay network that executes each operation in this
 * process, against a compiled schema. `createContext` is called once for each
 * operation and returns its context, as `result.createContext(store)` does.
 */
export default function createFetch(
  schema: GraphQLSchema,
  createContext: () => CompilerContext,
): FetchFunction {
  return (request, variables) =>
    Observable.create<GraphQLResponse>((sink) => {
      const controller = new AbortController();
      const run = async (): Promise<void> => {
        if (request.text === null) {
          // A persisted operation has an id and no text to execute.
          throw new Error(`The operation ${request.name} has no text.`);
        }
        const result = await executeLocal({
          schema,
          source: request.text,
          variableValues: variables,
          contextValue: createContext(),
          abortSignal: controller.signal,
        });
        for await (const payload of adaptToRelayPayloads(result, {
          signal: controller.signal,
        })) {
          // Relay's response type does not accept a payload as it is typed
          // here: this cast is the application's statement that it does.
          sink.next(payload as GraphQLResponse);
        }
        sink.complete();
      };
      run().catch((error: Error) => {
        // An aborted execution rejects with one of several errors: test the
        // signal, not the error class.
        if (!controller.signal.aborted) {
          sink.error(error);
        }
      });
      // Relay calls this when it unsubscribes from the request.
      return () => controller.abort();
    });
}
```

The same text is [`examples/relay/createFetch.ts`](examples/relay/createFetch.ts), which this package type-checks; a test holds the two equal. `Network.create(createFetch(schema, () => createContext(store)))` is the network of the environment. Relay's unsubscription aborts the signal, which the function gives to both `executeLocal` and `adaptToRelayPayloads`: the execution is cancelled and the payloads end with an error, and the function tests `signal.aborted` before it reports one. Relay's `GraphQLResponse` type does not accept a payload as this package types it, so the application casts. An operation compiled without its text (a persisted one) is reported as an error: resolve its text first if you persist operations.

## Fast boot: the extraction artifact

Pass 1 (the SPARQL extraction) is the only part of compilation that needs the store — and its output is ~2 KiB of serializable JSON. Snapshot it at build time and every subsequent boot skips the store entirely:

```typescript
// the build step: compile once from the store, write the two artifacts
import { writeFileSync } from "node:fs";
import { createStore } from "@canonical/ke";
import { loadEngine, readSources } from "@canonical/ke/node";
import { compile, hashSources, serializeExtraction } from "@canonical/ke-graphql";

const sources = readSources({
  patterns: ["ontology.ttl", "data/**/*.ttl"],
  cwd: import.meta.dirname,
});
const store = await createStore({
  engine: await loadEngine(),
  sources,
  prefixes: { lib: "https://example.org/library/" },
});
const compiled = await compile(store, { provider: "library" });

const contents = sources.map((source) => source.content);
writeFileSync("schema.graphql", compiled.sdl);
writeFileSync(
  "extraction.json",
  serializeExtraction(compiled, hashSources(contents)),
);
```

```typescript
// boots the schema in ~10 ms — no Oxigraph, no TTL parse, no SPARQL —
// with no store at all until the first data query:
import { createStore } from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
import { compileFromExtraction } from "@canonical/ke-graphql";

const result = compileFromExtraction(artifactJson);
// The store is made meanwhile, and not awaited: TBox queries answer now, but
// for a class's `label`, `_meta` and `instances`; those and data queries await
// the store.
const storeReady = loadEngine().then((engine) =>
  createStore({ engine, sources, prefixes }),
);
const ctx = result.createContext(storeReady);
```

Pass `serializeExtraction` the result of `compile`. It states the options that shaped the schema (`schemaOptions`), and the artifact holds every one of them with the value the compile used, a default included: a boot gives the schema that was built, and a later version of the library that changes a default boots the same schema from the artifact. `compileFromExtraction` takes run-time options only: the compiler refuses a schema option there, and one passed from untyped code is ignored.

`extensions` hold functions, so an artifact cannot store them. It holds what they defined (`extensionDefinitions`), each as SDL prints it and under its schema coordinate: under `Type.field`, a field they added to a type of the schema, with its description, arguments, type and deprecation; under `Type`, a type they brought with them, which is one their fields refer to, directly or through another such type, and that the schema does not have without them. Every boot passes the extensions again: a boot that passes none, or some that define another field or type, or the same one differently, or the fields of a type in another order, throws instead of serving another schema, and the message lists each difference on lines of its own. What an SDL does not say is not compared: the resolver of a field, the other functions of a type (`resolveType`, `isTypeOf`, a scalar's `serialize` and `parseValue`), and the value behind the name of an enum member. A boot that passes the same definitions with other functions boots the same schema, and answers with what those functions return.

The definitions are compared as text that `graphql` printed, so an artifact built with extensions is booted by the version of the library that built it. A release whose `graphql` prints a definition differently changes `ARTIFACT_VERSION`, and the artifact is then refused as one of another format and built again.

The extraction itself does not depend on those options, so a parsed artifact (`SerializedExtraction`) boots another schema when you replace values in its `options`: the one that a compile of the same sources with the new options gives. Keep the options you do not replace (`{ ...artifact.options, validationReport: false }`), since an artifact that leaves one out is refused. A replacement that is `undefined` erases the value in that spread, and is refused in the same way: leave it out. To boot with other extensions, replace `extensionDefinitions` with what those define (`(await compile(store, { extensions })).extensionDefinitions`).

The artifact embeds a `sourcesHash` fingerprint of the TTL it was built from. Compare it with `hashSources(contents)` of the sources you load before booting from it (`deserializeExtraction(artifact).sourcesHash`): on a match boot from the artifact, on a mismatch call `compile(store)`. The check is the caller's: `compileFromExtraction` builds whatever artifact it is given. `compile` throws a `CompilationError` on any error diagnostic, so running the build step in CI puts ontology changes under the same discipline as code.

## Performance

Measured by the committed benchmark (`bun run bench`, 250-entity graph):

| Path | Cost |
|---|---|
| Schema boot from artifact (`compileFromExtraction`) | **~10 ms** — no store |
| Live compile (Pass 1 + passes 2–7 + validate) | ~50–110 ms |
| Detail page / `node()` with `loaderCache: "process"` | **~0.7 ms** |
| Listing `first: 24` | **~0.6 ms** warm — pagination runs on the URI list; only the page hydrates |
| TBox / ontology browsing | ~0.4 ms — store-free, but for a class's `label`, `_meta` and `instances` |

`loaderCache: "process"` shares DataLoader caches across requests — sound because a store does not change once it is made, and a context over another store gets new caches. Only a context made over the store itself shares them: one made over a promise of a store (`createContext(storeReady)`) has caches of its own, whatever the option says, so pass the store once it is made. The shared caches are **bounded LRUs** (`processCacheSize`, default 10,000 entries each), so enumerating distinct IDs can't grow them without limit; evicted entries are simply re-queried, and failed batches are evicted, never memoized. The default `"request"` keeps the textbook per-request isolation.

The ladder to zero: a warm process answers in microseconds; Lambda-style containers pay one ~80 ms boot per container with the artifact; Cloudflare Workers (WASM precompiled at deploy, TTL in the bundle as text — see `examples/cloudflare-worker`) cold-start in ~25–60 ms; and with persisted queries in front of a CDN, responses are pure functions of *(hash, variables)* until the next deploy — cacheable to 0 ms. For fully static deployments, `extractStatic` removes the runtime altogether.

## Package boundary

| Entry | Exports | Dependencies |
|---|---|---|
| `@canonical/ke-graphql` | `compile`, `compileFromExtraction`, `serializeExtraction`/`deserializeExtraction`/`hashSources`, `executeLocal`, `storeRefusal`/`STORE_NOT_CONFORMING`, `extractStatic`, `mergeIncremental`, `adaptToRelayPayloads`, `createPersistedManifest`, connection/pagination helpers, all IR + diagnostic types | `graphql` (pinned), `dataloader` |
| `@canonical/ke-graphql/http` | `createGraphQLHandler`, `graphiqlHtml` | the root, plus platform-native fetch |
| `@canonical/ke-graphql/naming` | `camelize`, `pluralize`, `pluralizeSingular`, `stripVerbPrefix` | none |

Consumers that never serve — static extraction in CI, SSR-only processes, tests — never load a byte of HTTP or GraphiQL code.

## Migrating from 0.53

The schema plugin is gone with the store plugins of `@canonical/ke`: a schema is compiled from a store that exists. On Node, the package now declares the versions it runs on, 24 and later (`engines` in its manifest); 0.53 declared none.

| Before | Now |
|---|---|
| `createSchemaPlugin(options)` in `plugins`, then `store.api<SchemaPluginApi>("ke-graphql")` | `await compile(store, options)` |
| `SchemaPluginApi` | `CompilerResult`, which `compile()` and `compileFromExtraction()` return |
| `SchemaPluginExtra.extraction` | `compileFromExtraction(artifact, runtimeOptions)`; comparing the artifact's `sourcesHash` with `hashSources()` of the sources is the caller's check |
| `serializeExtraction(extraction, sourcesHash)` | `serializeExtraction(compiled, sourcesHash)`, with the result of `compile` |
| `compileFromExtraction(artifact, options)` with options that shape the schema | Pass those to `compile`, whose result `serializeExtraction` writes; `compileFromExtraction` takes `extensions`, `onRuntimeWarning`, `loaderCache` and `processCacheSize` |
| `compileFromExtraction(artifact)` of a schema compiled with `extensions` | Pass the same `extensions`: a boot without them, or with a field they add or a type they bring defined differently, throws |
| An artifact written by 0.53 | Build it again: it does not say which options shaped its schema, and it is refused |
| The `sdlOutput` option | Write `result.sdl` to the file yourself |
| `SchemaPluginOptions` | `CompileOptions` |
| `CompilerContext.servedRun` | None: a store has one run, `store.validation` |
| The refusal reasons `"reloaded"` and `"validating"` | None: `StoreRefusal["reason"]` is `"failed"` or `"violations"` |
| `relayFormatAdapter(results)` | `adaptToRelayPayloads(result)`, which also takes a plain result; the payload of a deferred fragment holds all the data delivered so far at the fragment's path, no longer only what is new, and a fragment that adds nothing gets a payload too; a payload carries each `GraphQLError` as the plain object its `toJSON()` returns, no longer as the instance |
| An `IncrementalResults` written by hand, or taken from graphql's own executor | Add its `operation`, `{ schema, document, variableValues, operationName }` (`ExecutedOperation`): `adaptToRelayPayloads` requires it, `mergeIncremental` does not |
| `isIncrementalResults(result)` on what graphql's own `experimentalExecuteIncrementally` returns | It no longer compiles: that result has no `operation`, so it is not a `LocalExecutionResult`. Test `"initialResult" in result`, then add the `operation`; `isIncrementalResults` is for what `executeLocal` returns |
| An incremental stream that ends without a payload whose `hasNext` is `false` (written by hand, or of an execution that was aborted), which `mergeIncremental` merged from the part that arrived and `relayFormatAdapter` ended with `is_final` | `mergeIncremental` and `adaptToRelayPayloads` reject: ``the stream of the incremental result ended before its last payload``. End a stream written by hand with `{ hasNext: false }`, or give its initial result `hasNext: false` when it has no later payload |
| A function, or another value that is not plain data, inside `mappings`, `nonNullOverrides` or `standardVocabFields`, which `compile` ignored | Remove it: `compile` throws an `Error` that names the option |
| A list typed `NonNullOverrides[string]` that code writes to | Declare the list as `string[]`: `NonNullOverrides` is `Record<string, readonly string[]>` |

## Development

```bash
bun run demo            # GraphiQL on http://localhost:4000/graphql in under a second
bun run test            # the fixture-suite tests, with coverage gates
bun run check           # biome + tsc + webarchitect
bun run bench           # the numbers in this README
bun run record:surface  # re-records surface/ from the sources
```

`bun run demo` boots `demo/server.ts` against `demo/graph.ttl` — the library
ontology from this README with a few shelves of data — logging ke's load
activity (sources, triple counts), the compiler diagnostics, and a ready-made
`curl`. It serves GraphQL + GraphiQL with `@defer` enabled, so every example
above can be pasted straight in. The folder is type-checked and linted with
the package but ships nowhere: it is excluded from the build and the npm
tarball.

`examples/relay/createFetch.ts` is type-checked and linted with the package in the same way. It imports `@canonical/ke-graphql` as an application does; `tsconfig.json` maps that name to `src/index.ts` so the example is checked against the sources, not against a build. `examples/relay/relay-runtime.d.ts` declares the names of `relay-runtime` it uses, because this package does not install Relay.

`surface/` holds the recorded public surface: one text file for each entry of the `exports` map (`root.txt` for `@canonical/ke-graphql`, `http.txt`, `naming.txt`), listing every exported name with the text of its declarations. A name whose re-export or import carries `type` is listed as `type <name>`. A module exported as a namespace (`export * as ns`) is listed as its exports, each named `ns.<member>`. An entry cannot re-export from another package, whether one name or all of them (`export * from "<package>"`): a signature declared outside this package cannot be listed, so the test fails with an error that names the export or the module.

`bun run test` compares the files of `surface/` with the declarations the compiler emits from the current sources. It fails when a file is absent, differs, or matches no entry, and it never writes one. When a change to the surface is intended, run `bun run record:surface` and commit the difference with the change, so that the review shows every name and signature that moved.

`surface/unexported-types.txt` lists each declaration that an exported signature reaches and that no entry exports: the types it names, the `unique symbol` constants it uses as property keys, every export of a module it names whole (`typeof import("./x.js")`), and what those declarations name in turn. Each one has a line `<name> (<declaring file>) <- <entry>: <exported names that reach it>`, followed by the text of its declarations, so a change to its fields fails the test too. A caller can receive such a type but cannot name it. The root entry exports every type its signatures name, so the file is empty, and a test holds it empty: a signature that reaches a type no entry exports fails the test until the type is exported.

`surface/augmentations.txt` lists each `declare module "…"` and `declare global` block of a declaration file that an entry loads. This package has none, so the file is empty.

The check and the command are the scripts of `@canonical/ke`, in `../ke/scripts`, run on this package. They read the declarations through the compiler's programmatic entry points, which TypeScript 7 publishes only as `typescript/unstable/*`, so a compiler update can require a change to them.

The intermediate representations (`RawExtraction`, `OntologyIR`, `MappedIR`) are exported public contracts, not internals — tooling can consume them the way Prisma generators consume the DMMF. They are pinned by the golden-SDL snapshot in the test suite, so changes to the emitted shape are caught.

A separate, coarser question can be asked of the same emission: does it satisfy `@canonical/prism-contract`, the data contract a documentation-site provider must offer? That is semantic subsumption — `findBreakingChanges` with the contract as the old schema and an emitted SDL as the new one, zero violations meaning the emission is a conformant superset.

**That check does not belong here**, and is not run here. A compiler that carried its own conformance check would be marking its own homework, so the check lives on the contract's side: `@canonical/prism-contract` (`packages/engine/prism-contract`) compiles a small graph with this package in its own tests, a development dependency, and checks the emission against the contract. A change to the emitted shape can therefore turn that package's suite red.

This package takes no dependency on the contract, not even a devDependency, and carries no `contract.test.ts`. The arrow points one way.
