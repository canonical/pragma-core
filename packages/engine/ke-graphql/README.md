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

The compiler runs as a ke plugin: when the store finishes loading, the schema is ready alongside it.

```typescript
import { createStore } from "@canonical/ke";
import { createSchemaPlugin, type SchemaPluginApi } from "@canonical/ke-graphql";
import { createGraphQLHandler } from "@canonical/ke-graphql/http";

const graphql = createSchemaPlugin();

const store = await createStore({
  sources: ["./ontology.ttl", "./data/**/*.ttl"],
  prefixes: { lib: "https://example.org/library/" }, // display prefixes + the `lib:dune` lookup shorthand
  plugins: [graphql],
});

const { schema, sdl, createContext } = store.api<SchemaPluginApi>("ke-graphql")!;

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

Everything below is the compiler's actual output for this input — regenerate it any time with `pragma graphql build`.

Given a small ontology and some data:

```turtle
@prefix lib: <https://example.org/library/> .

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

the compiler emits the following (fields lightly reordered for reading, Relay boilerplate and the TBox types elided — `pragma graphql build` regenerates the full file):

```graphql
# ke-graphql · canonical SDL
# graphql-schema-spec: 1
# provider: unknown
# mode: annotated
# validated-store: false
# revision: 0
# prefixing: none
# shacl-profile: shacl-1.2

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
}
```

Reading the output back against the input shows most of the compiler's rules at once:

- **`Work` became an interface.** It has subclasses and no direct instances, so it's abstract — and because all of its concrete implementors are full entities, the interface itself implements `Node`, which is what lets Relay refetch a fragment written against `Work`. (A class with subclasses *and* direct instances of its own stays a concrete type and earns a `V016` warning: a supertype-typed field can't surface its subclasses' fields. Force it abstract with `{ abstract: true }` when it has no direct instances; the interface-plus-companion-type alternative is a deferred option.)
- **`hasAuthor` became `authors`.** Field names strip a leading `has`/`is` verb; list fields are pluralized (`category → categories`, `child → children` — the pluralizer knows the irregulars).
- **`reviews` is a plain list while `authors` is a connection.** `Review` instances are blank nodes: no URI means no global ID, no cursor, no standalone resolution. The compiler marks such classes *embeddable* and resolves them inline from the parent's own triples. Everything URI-addressable gets a paginated Relay connection instead. An embeddable still carries `_meta`, because knowing your own class is a fact about the class, not about identity — and it means a class with zero properties of its own still compiles.
- **One field per side of the inverse pair, and direction doesn't matter.** `hasAuthor`/`authored` produce `Book.authors` and `Author.authoreds` — never the duplicates. At resolution time each side takes the union of forward and reverse assertions, so data written in either direction answers identically from both ends.
- **`inPrint: Boolean` works even though the data says `"true"`.** Real-world TTL stores booleans as strings; the resolver coerces (`"true"/"false"/"1"/"0"`) and reports anything else through the runtime-warning channel instead of crashing the response.
- **Identity is the absolute IRI**, not an opaque token and not a prefixed form. `uri: ID!` on every node, `node(id: "https://example.org/library/dune")`, the loader keys, and the connection cursors are all the same string — one currency, so an `after:` cursor can never quietly miss. The prefixed form survives in exactly two places, neither of them identity-bearing: the singular `book(uri: "lib:dune")` lookup ARGUMENT, as a typing convenience, and `_meta.curie`, the DISPLAY form — a string to render, never to store, send back, or compare. `toPrefixed` is exported so a consumer can compute it themselves too.
- **Everything generic moved behind `_meta`.** `title`/`label`/`comment`/`definition` are `EntityMeta` fields with a `lang` argument, so the whole data surface — every field name except `uri` and `_meta` — belongs to your ontology. `title` is total: it falls through label, then any-language literal, then the IRI local name, so a lens always has something to render.

About `authoreds` — that's the pluralizer being mechanically right and ergonomically wrong. Which brings us to:

## Annotation-driven binding: the `graphql:` vocabulary

The primary transport for projection intent is the ontology itself. Thirteen annotation terms — declared on the class or property they describe and captured by the extractor from any loaded source — bind the same knobs the config once carried, so every consumer of an ontology resolves it identically:

```turtle
@prefix graphql: <https://pragma.canonical.com/graphql#> .

lib:Book     graphql:name "Publication" ;         # verbatim type name
             graphql:expose true ;                # allowlist member under mode: "explicit"
             graphql:titleFrom lib:heading .      # _meta.title reads lib:heading first
lib:authored graphql:name "works" .               # verbatim field name — never pluralized/prefixed
lib:hasPublisher graphql:singular true .          # cardinality without owl/SHACL markers
lib:title    graphql:searchable true .            # search-index membership (IR capture only — see below)
lib:cites    graphql:inverse lib:citedBy .        # declared pair, same semantics as owl:inverseOf
lib:Annotation graphql:embeddable true .          # force embedded shape
<https://example.org/library/> graphql:prefix "lib" .  # namespace prefix, ahead of the registered map
```

> Declare the prefix exactly as above. The extractor matches annotation terms by namespace: assertions under any other IRI — including near-misses like an `http://` form — are ignored without a diagnostic.

The class-side terms are `name`, `abstract`, `embeddable`, `expose`, and the four descriptive sources `titleFrom`/`labelFrom`/`commentFrom`/`definitionFrom` (nearest ancestor wins — annotate a root class to cover its tree); the property-side terms are `name`, `singular`, `inverse`, `searchable` (`nonNull` is removed: it refuses the compile with `A009`, which shows the shape to write instead, as does the removed `nonNullOverrides` option); `prefix` targets the namespace or ontology subject. `searchable` is **IR capture only** in this release: it is validated and carried on `OntologyIR.graphql`, and no schema surface reads it — no root field, no connection, no `OntologyProperty` field — so the emitted SDL is byte-identical with or without it. Annotate for it if you are modelling ahead; expect no behavior from it yet. Validation is loud and never tiebreaks: conflicting values are a fatal `A001`, foreign targets (`rdfs:label`, an absent vocabulary, a typo) a fatal `A002`, malformed values a fatal `A003`; an unrecognized local name or inapplicable target is ignored with `A004`. Under `mode: "auto"` the annotations are deliberately not consulted (`A006`) — the escape hatch that compiles even a broken annotation set.

## Custom mappings (config — deprecated)

Config mappings survive as the workspace-local shadow: keys are full IRIs or prefixed names; values override one aspect each. A config key that contradicts an annotation **wins per key** with an `A005` warning naming both values — the draft-locally workflow. Upstream the value into the ontology and delete the key when it stabilizes. (The synthetic `inverse: { graphqlName }` form stays config-only: a synthesized field has no IRI to annotate.)

```typescript
const graphql = createSchemaPlugin({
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

Nullability is deliberate and honest: `uri` and `_meta` are non-null, list and connection fields are non-null with empty defaults — and *everything else is nullable*, unless the store enforces its shapes. SHACL `sh:minCount` at violation severity is always **recorded** (queryable as `ClassProperty.required`); it makes a field non-null only on a store created with `validation: "enforce"` (next section), never from configuration or an annotation.

## Required fields on a store that enforces its shapes

**Precondition.** `validation: "enforce"` requires the store's definitions (ontologies and shapes) in ke's `DEFINITIONS_GRAPH`; ke refuses to create or reload an enforcing store with none there. The validator and this compiler then read the definitions' shapes the same way, from that graph alone (data can add shapes, never alter one of these), and every run records the digest of what it enforced from them: a schema serves only a run whose digest equals the one it was promoted from (`shapes-changed` otherwise).

Create the store with `validation: "enforce"` and the schema promises its required fields: a singular field is `T!` when every one of these holds (the rule is the exported pure function `decidePromotion`):

| Clause | What it takes |
|---|---|
| Required | A property shape at `sh:Violation`, active, attached directly (`sh:property`) to a node shape with a class target (`sh:targetClass`, or the shape being the class) on the field's class or an ancestor, with the property as its whole path, states `sh:minCount 1` or more. Warnings, infos, `sh:deactivated` shapes, `sh:condition`, `sh:or`/`sh:xone`/`sh:not`, qualified shapes, node targets and inverse or complex paths never require |
| No stand-in | That shape states no `sh:defaultValue` and no `sh:values`: under SHACL 1.2 they satisfy the minimum with no triple, and the field serves no default |
| Validated as its type | The field is not on an embeddable type: an untyped blank node takes the field's range without being validated as it |
| Kind pinned | **Scalars**: an `sh:datatype` the scalar reads with no coercion that can fail, through the XSD derivation tree and `owl:onDatatype`: `Int` from `xsd:int`, `xsd:unsignedShort` or narrower (an `xsd:integer` may not fit in 32 bits), `Float` from `xsd:int`, `xsd:unsignedInt` or narrower (`xsd:double` admits NaN and INF, an `xsd:decimal` has no bound, and an `xsd:long` above 2^53 reads inexactly), `Boolean` from `xsd:boolean`, `String` from any datatype. A value-per-language field (`rdf:langString` with `sh:uniqueLang`) qualifies: it falls back to any language. **Objects**: `sh:nodeKind sh:IRI` and an `sh:class` of the field's type or a subclass whose every class below is declared `owl:Class`, concrete and projected. **Embedded**: `sh:nodeKind sh:BlankNode` and a concrete range. A union-typed field never qualifies. A list names no class or datatype |
| Interfaces | An interface field is `T!` only when every type and interface that implements it is |

Lists stay `[T!]!`. Every required field that stays nullable gets an info diagnostic, `M007`, saying what to add to the shape.

**What the schema reads, and what is never lost.** When the store loads its definitions into ke's `DEFINITIONS_GRAPH` (load each definitions file with `{ patterns: [path], graph: DEFINITIONS_GRAPH }`; the command line's packs do), the compiler reads every definition from that graph alone: classes and subclass links, properties with their domains and ranges, inverses, datatypes, unions, `graphql:` annotations, annotation values and shapes; under `"report"` a class's abstract and embeddable shape is inferred from the instances the definitions themselves state, never from the data's, and under `"enforce"` from declarations only. Data can then never change the schema nor break the compile: a definition stated outside that graph is ignored with a warning (`V021`) naming its subject, and a shape stated there still validates the store (it can refuse an enforcing store) but never shapes the schema. Without a definitions graph the schema depends on everything loaded: under `"report"`, abstract and embeddable classes are also inferred from instance counts; under `"enforce"` they come from declarations only. On an enforcing store, data no type could serve refuses the store rather than vanish (`hidden-instances`, naming the class, an instance and what to declare): a direct instance of a class declared abstract, an instance typed only with a subclass the definitions do not declare, or a blank node of a class not declared embeddable; a class declared abstract that the definitions themselves give an instance is a compile error (`V015`). Its header says `validated-store: true`.

**An entity served as a type is an instance of it.** The entity loader is the one place that decides what an entity is served as: every lookup, listing, object, list, inverse and union field asks for its IRI as the field's type, and answers null (or leaves it out of a list) unless the entity is an instance of that type's class or a declared subclass. `node(id:)` and the report's `focus` ask for the entity as its own type.

**The gate travels with the schema.** The schema's root fields (all but `validation`) and its promoted fields refuse to resolve while the store cannot be served, whatever executes the schema (`graphql()`, `execute()`, the HTTP handler); each checks again once its value is in, and every answer the loaders get from the store is checked to come from the run the context was made under, so a reload that lands inside an operation refuses it rather than mix two graphs (ke swaps a reloaded graph in whole, so no single read ever sees a half-loaded one). `executeLocal` checks first and last and answers one error and no data:

```json
{ "errors": [{ "message": "The store does not conform to its shapes, so this schema does not serve it; query `validation` for the report.",
  "extensions": { "code": "STORE_NOT_CONFORMING", "reason": "violations", "violations": 1,
    "first": { "focus": "http://example.org/d2", "path": "<http://example.org/title>", "message": "A document needs a title." } } }] }
```

The message names no data. `first` (and, for the other reasons, `error` or the hidden instance) is present only where the schema shows the report too: never under mode `"explicit"` nor with `validationReport: false`. A refused store still answers `validation` and introspection, by design, so what is broken can be seen; that exposes the report's results (focus IRIs, paths, values, messages) to whoever may query the schema, which is why a public deployment should set `validationReport: false`.

`reason` is `violations`, `failed` (the run could not complete), `hidden-instances`, `shapes-changed` (the run enforced other shapes than the schema was promoted from), `validating` (a reload is under way), `unvalidated` (the store does not validate itself), `reloaded` (the store reloaded after the operation's context was made, or while it ran) or `schema-changed`. A schema is bound, per store, to the run it serves: over a store with the schema plugin it serves while it prints the same SDL as the plugin's current schema; without the plugin, a result compiled from a store before that store's last reload is refused until compiled again (another store is served from the first run the schema serves there). `loaderCache: "process"` caches hold one validation run: a new run gets new caches. Warnings and infos never refuse, and the next good reload serves again. With `@defer`/`@stream`, the payloads are drained into one result before it is checked. At boot, `await storeRefusal(store, schema)` gives the reason as data: a server logs its `message` (which names data, for the operator) and serves the report; a command line prints it and exits non-zero.

## Shapes: what they add to the schema

The compiler reads SHACL through the knowledge engine (`store.describeShapes()`), the same reader the validator runs, so the schema and the validator agree on what is deactivated, conditional or a warning. Besides cardinality, the shapes give:

- **Types.** `sh:datatype` chooses the scalar where the ontology states no range; a single `sh:class` narrows a singular field whose range is abstract to the subclass's type. A shape the engine cannot read refuses the compile, naming the node shape, the path and the reason: a schema is never built from a partial reading of the shapes (a store that validates itself records the same shape as a failed run and keeps serving; the schema is a different concern). A shape that truly contradicts the ontology refuses the compile too: an `sh:datatype` that neither derives from the range nor is a base of it, a custom datatype followed through `owl:onDatatype` to its base (`xsd:string` on `xsd:anyURI`, `V018`; `xsd:nonNegativeInteger` on `xsd:integer` and a pattern-restricted `xsd:string` on `xsd:string` are fine; `rdf:langString` on `xsd:string` is a warning, since a tagged literal is not an `xsd:string` but labels are routinely typed so), a datatype on object values (`V018`), a class on literal values (`V019`), a minimum above a maximum (`V017`). An `sh:class` unrelated to the range by subclassing is a `V019` warning: OWL classes overlap unless declared disjoint.
- **Severity.** Only constraints at `sh:Violation` decide a type, a cardinality or `required`, and a property shape's severity is its own, never its node shape's. Where shapes on one path disagree on hints, a violation-severity shape wins, then the lower `sh:order`, then the shape's identity.
- **One value per language.** A property shaped `sh:datatype rdf:langString` with `sh:uniqueLang true` becomes `field(lang: String = "en"): String`, answering the value tagged `lang`, else the untagged one, else the least by (tag, value), so a query that names no language still gets a value.
- **Descriptions.** A field's description is the shape's `sh:description`, else the property's definition, then one line of the limits (`Pattern: ^[a-z]+$. At most 40 characters.`).
- **Field metadata.** `ClassProperty` serves `label` (`sh:name`), `description`, `order`, `group` (a `PropertyGroup` with its label and order), `defaultValue`, `minCount`, `maxCount`, `pattern`, `minLength`, `maxLength` and `oneOf` (`sh:in`, never an enum type). `_meta.fields` lists grouped fields first, by the group's `sh:order` (unordered groups after ordered ones) then its IRI; then by the field's `sh:order`; then by the property's local name. `orderClassFields(ir, classNode)`, exported, gives that order for any caller.

## The validation report

Create the store with `validation: "report"` (or `"enforce"`) and it validates itself after every load and reload. The schema serves that run — the same one the store writes into its validation graph — and serves `null` when the store does not validate. `validationReport: false` leaves the report out of the schema altogether (default `true`: a store only has a report when it was made to validate itself). Under `mode: "explicit"`, results about things the schema does not expose are neither listed nor counted, shape targets name no unexposed class and no node, a failed run's reason is withheld, and `violationFree` and `conforms` are null whenever a result is hidden, since the schema cannot vouch for what it does not show; in every other mode they are never null. A public deployment of a store that validates itself should set `validationReport: false`.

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

`shape(id:)` answers one broken shape and, through its `results`, the things that break it. A result's `id` (also its cursor) is its IRI in the store's validation graph, and `sourceShape` and `shape` are the shape's stable identity (its IRI, or `urn:ke:shape:<digest>` for a blank-node shape), so a result and a shape read the same in GraphQL, in SPARQL and across reloads. Results are data, never GraphQL errors.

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
      type { label definition superclasses { label } }      # the OWL class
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
    subclasses { label }
    instances(first: 10) { edges { node { uri } } }         # TBox → ABox hop
  }
}
```

This is what powers documentation UIs: "which fields *should* this entity have, which are required, what does good look like" — asked of the schema itself, in the same query as the data. The reflective surface reads the compiler's frozen IR, **not the store** — labels, definitions, cardinality, sub/superclasses, `isAbstract`, even `instanceCount` (a Pass 1 statistic) — so ontology browsing answers before the TTL finishes parsing and even against a disposed store, and it can't disagree with the schema's own shape because both came from the same compilation. The one exception is `OntologyClass.instances`: it hands back real entities, so it reaches the store through the same loaders as any data field and needs a live one.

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

## Plugin options

```typescript
createSchemaPlugin({
  mappings,                          // DEPRECATED — CustomMappings (above); config wins per key with A005
  extensions,                        // consumer fields — object or factory form (below)
  relay: true,                       // Node/uri/_meta/connections/root queries (default true)
  incremental: false,                // add @defer/@stream directives (below)
  sdlOutput: "./schema.graphql",     // write the SDL on every compile that prints one — feed
                                     // relay-compiler (artifact boots skip printing and leave
                                     // the file untouched)
  prefixing: "none",                 // or "all" — namespace-prefix EVERY field name
  mode: "annotated",                 // "auto" (ignore annotations) | "annotated" (bind them)
                                     // | "explicit" (graphql:expose allowlist)
  provider: "library",               // stamped into the SDL provenance header
  revision: "a1b2c3d",               // stamped into the SDL provenance header
  standardVocabFields: {             // DEPRECATED, superseded by the graphql:*From annotations:
    Category: { "http://www.w3.org/2000/01/rdf-schema#label": "label" },
  },                                 // opt-in instance-level rdfs:label/comment as ordinary fields
  loaderCache: "request",            // or "process" — see Performance
  extraction: "./extraction.json",   // precomputed boot artifact — see Fast boot
  onRuntimeWarning: (w) => log.warn(w),  // coercion failures at resolve time
});
```

`onReload` recompiles when the store reloads — note that with ke's `cache:` configured, `store.reload()` short-circuits on a cache hit, so dev flows that edit TTL should call `reload({ force: true })`.

## Extensions

Domain-specific computed fields stay out of the compiler and in your code. The object form covers scalar-typed fields; the **factory form** receives the generated types, for extension fields typed as them:

```typescript
extensions: (types) => ({
  Book: {
    citation: {
      type: GraphQLString,
      resolve: (book) => formatCitation(book),       // book is an EntityValue
    },
  },
  Query: {
    search: {
      type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(SearchHitType))),
      args: { query: { type: new GraphQLNonNull(GraphQLString) } },
      resolve: (_s, args, ctx) => ctx.searchIndex.search(args.query),
    },
  },
})
```

Extensions are validated at composition: an unknown type name is `C001`, a clash with a generated field is `C002` — both fatal, both reported together. Extension resolvers receive the `CompilerContext` (the loaders, the name map, the store escape hatch) and may stash their own state on it.

## Serving over HTTP

```typescript
import { createGraphQLHandler } from "@canonical/ke-graphql/http";

const handler = createGraphQLHandler(schema, {
  context: (request) => createContext(store),   // fresh DataLoaders per request
  graphiql: true,            // GET + Accept: text/html → GraphiQL (dev default)
  cors: true,
  introspection: true,       // default: dev on, production off
  maxDepth: 12,              // built-in depth limit (default 20; 0 disables)
  validationRules: [         // add your own rules on top (e.g. cost analysis)
    createComplexityRule({ maximumComplexity: 1000, estimators: [...] }),
  ],
  persistedQueries: {        // strongest hardening: only build-time queries execute
    get: (hash) => manifest[hash] ?? null,
    allowArbitraryQueries: false,
  },
  hideFieldSuggestions: true,   // no "Did you mean…?" schema enumeration (prod default)
  maskErrors: true,             // generic message for internal errors (prod default)
  formatError: (e) => redact(e),
  onOperation: ({ operation, duration, errors }) => metrics.record(...),
});

Bun.serve({ fetch: handler });   // or compose with other handlers by pathname
```

The handler is a plain `(Request) => Promise<Response>` — no framework, same composition pattern as `createSparqlHandler`. It implements GraphQL-over-HTTP (GET with query param, POST JSON, persisted-query extension), answers CORS preflight, honors `Accept` q-values, and serves nothing it wasn't asked to: the handler provides *seams*, the consumer provides *policy*. Build the persisted manifest from your client's compiled operations with `createPersistedManifest(operationTexts)` (SHA-256, the Relay/Apollo convention).

**Built-in hardening defaults.** On top of those seams, the package ships a baseline production posture from its `hardening` domain (all named, exported, and tunable — never magic numbers buried in a resolver): every connection is page-size-clamped (`DEFAULT_PAGE_SIZE` 50, `MAX_PAGE_SIZE` 100), so a list is never unbounded and a client can't demand an oversized page; queries nested deeper than `maxDepth` (default `DEFAULT_MAX_QUERY_DEPTH`, 20) are rejected, bounding the recursion that cyclic types otherwise allow; IRIs that would break out of a SPARQL `IRIREF` are dropped before interpolation, so a crafted `node(id:)` resolves to `null` rather than injected SPARQL; and in production (`maskErrors`, default on) an unexpected internal error is returned as a generic message — store and SPARQL internals never reach the client, while deliberate validation/argument errors pass through. `loaderCache: "process"` uses bounded LRU caches (next section) so ID enumeration can't exhaust memory.

GraphiQL's assets load as version-pinned UMD bundles from unpkg; air-gapped deployments supply their own page through the `graphiqlHtml` option.

## Incremental delivery (`@defer`)

`incremental: true` on the plugin adds the `@defer`/`@stream` directives (graphql v17 doesn't define them by default), and `incremental: true` on the handler streams deferred payloads as `multipart/mixed` to clients that accept it — everyone else gets a single, complete, drained-and-merged JSON response. Correctness can't be lost to a transport mismatch, only streaming.

One ecosystem wrinkle this package absorbs for you: graphql v17 emits the 2023 incremental payload format (`pending`/`incremental`/`completed`), while Relay's network layer still consumes the legacy shape (`path`/`label` per payload, `is_final`). The `relayFormatAdapter` translates between them — used in-process for SSR and by the handler's `incrementalFormat: "relay-legacy"` option. This is also why `graphql` is **pinned exactly**: the adapter is coupled to the pinned version's payload format, and upgrades should be deliberate, snapshot-diffed events.

## Executing without a server

The compiled schema is a value and `graphql(schema, query, context)` is a function call — every serving mode is a thin shell over it:

```typescript
import { executeLocal, extractStatic } from "@canonical/ke-graphql";

// In-process (SSR prefetch, tests, scripts) — no HTTP, no serialization.
// One context per render pass: DataLoaders batch across every concurrent
// Relay query in the same render.
const result = await executeLocal({
  schema,
  source: `{ books(first: 24) { edges { node { title } } } }`,
  contextValue: createContext(store),
});

// Build time (static sites, CDN): run the site's whole query set once,
// ship the results as JSON. uri-typed variables are enumerated against
// the store's own instance inventory; anything non-enumerable
// (pagination cursors) fails loudly instead of shipping partial data.
const artifacts = await extractStatic({
  schema, mapped: result.mapped, context: createContext(store),
  queries: [
    { name: "AllBooks", text: "{ books(first: 500) { edges { node { uri title } } } }" },
    { name: "BookPage",
      text: "query($uri: String!) { book(uri: $uri) { title authors(first: 10) { edges { node { name } } } } }",
      variables: { uri: "String!" } },
  ],
});
```

## Fast boot: the extraction artifact

Pass 1 (the SPARQL extraction) is the only part of compilation that needs the store — and its output is ~2 KiB of serializable JSON. Snapshot it at build time and every subsequent boot skips the store entirely:

```bash
pragma graphql build ./ontology.ttl "./data/**/*.ttl" \
  --sdl schema.graphql --extraction extraction.json \
  --prefix lib=https://example.org/library/
```

```typescript
// boots the schema in ~10 ms — no Oxigraph, no TTL parse, no SPARQL
createSchemaPlugin({ extraction: "./extraction.json" });

// or with no store at all until the first data query:
import { compileFromExtraction } from "@canonical/ke-graphql";
const result = compileFromExtraction(artifactJson, { loaderCache: "process" });
const storeReady = createStore({ sources, prefixes });   // not awaited!
const ctx = result.createContext(storeReady);            // TBox answers now;
                                                         // data queries await the store
```

The artifact embeds a `sourcesHash` fingerprint of the TTL it was built from. The plugin re-fingerprints the sources as ke loads them: match → fast boot; mismatch → a warning and a live compile. A stale artifact can cost you milliseconds, never wrong answers. `pragma graphql check` runs the same compile with no outputs and fails on error diagnostics — the CI gate that puts ontology changes under the same discipline as code.

## Performance

Measured by the committed benchmark (`bun run bench`, 250-entity graph):

| Path | Cost |
|---|---|
| Schema boot from artifact (`compileFromExtraction`) | **~10 ms** — no store |
| Live compile (Pass 1 + passes 2–7 + validate) | ~50–110 ms |
| Detail page / `node()` with `loaderCache: "process"` | **~0.3 ms** |
| Listing `first: 24` | **~0.7 ms** warm — pagination runs on the URI list; only the page hydrates |
| TBox / ontology browsing | ~0.1 ms — store-free |

`loaderCache: "process"` shares DataLoader caches across requests — sound because the store is immutable between reloads, and a reload produces a new compile (automatic invalidation). The shared caches are **bounded LRUs** (`processCacheSize`, default 10,000 entries each), so enumerating distinct IDs can't grow them without limit; evicted entries are simply re-queried, and failed batches are evicted, never memoized. The default `"request"` keeps the textbook per-request isolation.

The ladder to zero: a warm process answers in microseconds; Lambda-style containers pay one ~80 ms boot per container with the artifact; Cloudflare Workers (WASM precompiled at deploy, TTL as ke inline sources — see `examples/cloudflare-worker`) cold-start in ~25–60 ms; and with persisted queries in front of a CDN, responses are pure functions of *(hash, variables)* until the next deploy — cacheable to 0 ms. For fully static deployments, `extractStatic` removes the runtime altogether.

## Package boundary

| Entry | Exports | Dependencies |
|---|---|---|
| `@canonical/ke-graphql` | `createSchemaPlugin`, `compile`, `compileFromExtraction`, `serializeExtraction`/`deserializeExtraction`/`hashSources`, `executeLocal`, `storeRefusal`, `STORE_NOT_CONFORMING`, `decidePromotion`, `extractStatic`, `mergeIncremental`, `relayFormatAdapter`, `createPersistedManifest`, connection/pagination helpers, all IR + diagnostic types | `graphql` (pinned), `dataloader` |
| `@canonical/ke-graphql/http` | `createGraphQLHandler`, `graphiqlHtml` | the root, plus platform-native fetch |

Consumers that never serve — static extraction in CI, SSR-only processes, tests — never load a byte of HTTP or GraphiQL code.

## Development

```bash
bun run demo     # GraphiQL on http://localhost:4000/graphql in under a second
bun run test     # the fixture-suite tests, with coverage gates
bun run check    # biome + tsc + webarchitect
bun run bench    # the numbers in this README
```

`bun run demo` boots `demo/server.ts` against `demo/graph.ttl` — the library
ontology from this README with a few shelves of data — logging ke's load
activity (sources, triple counts), the compiler diagnostics, and a ready-made
`curl`. It serves GraphQL + GraphiQL with `@defer` enabled, so every example
above can be pasted straight in. The folder is type-checked and linted with
the package but ships nowhere: it is excluded from the build and the npm
tarball.

The intermediate representations (`RawExtraction`, `OntologyIR`, `MappedIR`) are exported public contracts, not internals — tooling can consume them the way Prisma generators consume the DMMF. They are pinned by the golden-SDL snapshot in the test suite, so changes to the emitted shape are caught.

A separate, coarser question can be asked of the same emission: does it satisfy `@canonical/prism-contract`, the data contract a documentation-site provider must offer? That is semantic subsumption — `findBreakingChanges` with the contract as the old schema and an emitted SDL as the new one, zero violations meaning the emission is a conformant superset.

**That check does not belong here**, and is not run here. The contract is authored by the documentation site, not by the compiler, and a compiler that vendored its own conformance check would be marking its own homework — so it belongs on the contract's side, published separately and reading the golden SDLs above. One consequence is worth knowing before you regenerate them: those goldens are that check's input, so a change to the emitted shape can turn a suite red in a package you never opened.

This package therefore takes no dependency on `packages/prism/*`, not even a devDependency, and carries no `contract.test.ts`. The arrow points one way.
