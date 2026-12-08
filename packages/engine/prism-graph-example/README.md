# @canonical/prism-graph-example

A **hand-written implementation of [`@canonical/prism-contract`](../prism-contract)** serving
a fictional metro network, built without the engine on purpose. With `@canonical/ke-graphql`,
it is one of the two independent implementations the contract is proven by, and the model for a
mock provider.

If the contract were secretly shaped around ke-graphql, or secretly required a compiler, this
package is where it would show — as awkwardness, or as a field that cannot be answered.

> **Deliberately not published.** `"private": true`. Its consumers are this repository's own
> tests and tools.

---

## Why it does not use ke-graphql

ke-graphql could produce a conformant schema from a metro ontology in an afternoon. That
would prove almost nothing.

- **It would be the same engine over different data.** One compiler satisfying the
  contract twice measures the compiler, not the contract.
- **It inverts the arrow.** The compiler *derives* a schema from an ontology; the
  contract is *authored*. Conformance-by-compiler therefore degrades into shaping the
  data until the compiler happens to emit the right names — which is a test of patience,
  not of the specification.

So this provider is `buildSchema(sdl)` and plain TypeScript objects. It starts **from**
the authored contract SDL, which it reads at runtime from `@canonical/prism-contract`,
so it cannot drift from it: change the contract and this package's contract gate is red
on the next run.

### `mode` and `prefixing` do not apply here

`mode` (`"auto" | "annotated" | "explicit"`) and `prefixing` are **ke-graphql compiler**
options. They govern how the compiler derives GraphQL names from an ontology.

**This provider derives nothing.** It implements the contract's fixed, structural names —
`uri`, `_meta`, `instances`, `superclasses`. There is no naming decision to configure,
so neither knob has an equivalent here. Do not go looking for them.

---

## What a provider must add to the contract — Finding A

**`buildSchema(contractSdl)` on its own cannot serve instance data.**

The contract declares exactly one type that `implements Node`: `OntologyClass`. So a
`NodeConnection` returned by `OntologyClass.instances` can legally contain nothing but
ontology classes. There is no type an ABox entity could *be*.

Every provider therefore extends the contract SDL with its own concrete `Node`
implementers. That extension is precisely what the contract's superset rule exists for:

```ts
const sdl = readContractSdl() + readExtensionSdl();   // src/lib/provider/providerSdl.ts
```

`schema/extension.graphql` adds `Line`, `Station`, `Interchange`, `Zone` and the
embeddable `GeoPoint`. `findBreakingChanges(contractOnly, extended)` returns zero, and
`satisfiesContract(readProviderSdl())` returns **zero violations**.

**Note what the extension does *not* contain: `extend type Query`.** Every type this
provider declares is reachable through the contract's own six root fields — `node(id:)`,
`search` and `OntologyClass.instances`. Adding provider root fields would have been easier and
would have demonstrated less.

---

## The dataset

A small fictional **metro/transit network**, in `src/lib/provider/dataset.ts`.

The subject matter is load-bearing. pragma's own graph is design systems, components,
code standards, jobs, personas, surfaces and layouts. A transit network shares **no**
vocabulary with any of it, so nothing here can be mistaken for a pragma fixture that
happens to have been renamed. (Biology and taxonomy were deliberately avoided: a domain
with its own taxonomic ranks blurs the line between the subject's hierarchy and RDFS
subclassing, and this dataset needs that line sharp.)

The file contains **inert records only** — no functions, no getters. All view
construction lives in `createExampleProvider.ts`, which keeps "a provider is some code
and a data file" literally true.

| What is in it | Which contract obligation it discharges |
| --- | --- |
| `metro:Stop` (abstract) → `metro:Station` → `metro:Interchange` | `superclass`, `superclasses` (transitive), `subclasses`, `isAbstract` |
| `metro:Line`, a second root class | `superclass: null` |
| `metro:Network`, a class with no GraphQL type of its own, served as `Thing` | a class needs no code to be served, slots included |
| rules on `metro:Stop` (location) and `metro:Line` (parent, status, version) | slots read from rules, inherited down the tree |
| `owl:versionInfo` on a fare zone, with no rule | a slot's standard-vocabulary default |
| a second ontology `geo:` with no label | `Query.ontologies` > 1, `Ontology.label` nullability |
| `rdfs:Class`, the metaclass | `EntityMeta.type` on an `OntologyClass` — see Finding B |
| `geo:Zone` with real instances, in the **second** namespace | `_meta.curie` must resolve a prefix per entity, not hardcode one |
| `metro:name` (DATATYPE, no domain), `metro:servesLine` (OBJECT, with `inverse`), `metro:note` (ANNOTATION) | all three `PropertyKind` values, `functional`, `inverse`, nullable `domain` |
| entity values keyed by property IRI (`values`) | facts and pointer slots read any property, not a fixed set of fields |
| 14 stations + 2 interchanges + 2 fare zones | `instances(first/after/last/before)` with real `hasNextPage` |
| `metro:ghost` — **no descriptive predicates at all** | the local-name tier of `_meta.title` |
| `https://metro.example/onto#` — **IRI with an empty local name** | the whole-IRI tier of `_meta.title` |
| `geo:GeoPoint`, an embeddable with no `uri` | the typename tier of `_meta.title` |
| a station labelled `{"": "Northgate", "fr": "Porte-Nord"}` | `title(lang:)` / `label(lang:)` are genuinely implemented, not accepted and ignored |
| instance IRIs that live **inside** the declared namespaces | `_meta.curie` can compact at all — see the curie section |

The embeddable is **not required by the contract** — nothing in the contract references a
non-Node value type. It is here to reach `_meta.title`'s last tier and to show that a
provider may add value types freely.

---

## `_meta.title` by hand — the verdict

`title(lang: String = "en"): String!` is **non-null**, so every provider owes a total
fallback chain. It was expected to be the awkward part. It is not.

The whole of it, in `src/lib/provider/descriptive.ts`:

1. the asserted label for the requested language, else the untagged literal
2. else any asserted literal in any language
3. else the IRI's local name
4. else the whole IRI
5. else the GraphQL typename (reachable only for something with no IRI — an embeddable)

**Verdict: writing it by hand was trivial, not awkward — eight lines of body, and a point
in the base's favour.** Two honest caveats:

- It is trivial *partly because* this provider chose a shape (a language → string map)
  that mirrors RDF literals. A provider whose records have a plain `name: string` writes
  `name ?? localName(uri)` and is done in two lines. Either way `title`'s totality costs
  nothing worth arguing about.
- What is genuinely expensive is not `title`. It is `type` and `fields` — see Finding B.
  The easy win here should not be allowed to obscure that.

The gate for this (`src/testing/integration/titleTotality.test.ts`) is driven **from the
dataset**, never from a hand-listed set of URIs: every entity, every class, and every
embeddable is checked, including in a language nobody wrote.

---

## Finding B — the contract makes a TBox mandatory

`EntityMeta.type: OntologyClass!` and `EntityMeta.fields: [ClassProperty!]!` are
**non-null**. A provider whose data is a flat list of records therefore **cannot be
conformant without inventing an ontology**.

This is the single largest cost the contract imposes on a hand-written provider, and it
is the honest answer to "is the base implementable without the compiler": yes — but only
if you are willing to author a TBox alongside your data.

It is arguably the correct design; self-description is the contract's whole premise. But
it is a *consequence*, and it should be stated rather than discovered. Measured cost, in
`createExampleProvider.ts`:

| Region | Code lines |
| --- | --- |
| TBox views and traversal (`ancestorsOf`, `fieldsOf`, `propertyView`, `classPropertyView`, `classView`, `nullableClassView`, `superclassOf`) | **94** |
| the `_meta` wrapper itself (`metaView`) | **17** |
| **total attributable to the non-null TBox** | **111** |
| everything else in the function body (entities, connections, ontologies, root fields) | 122 |

Nearly half the provider is TBox machinery that exists only because those two fields are
non-null. A `type: OntologyClass` (nullable) and `fields: [ClassProperty!]` (nullable)
would let a flat-record provider conform in roughly half the code.

One side effect worth naming: because `OntologyClass` itself implements `Node`, a class
needs a class. This dataset declares `rdfs:Class` for that, which is an instance of
itself — so the tower terminates honestly rather than by fiat.

---

## Finding C — `_meta.field(name:)` had no defined key. **The contract closed it.**

Building this provider surfaced a real hole. `_meta.fields` returned `[ClassProperty!]!`,
and neither `ClassProperty` nor `OntologyProperty` exposed anything called `name` — so a
client that enumerated `_meta.fields` **could not derive a legal argument for
`_meta.field(name:)`**. The argument round-tripped through nothing. It worked in
ke-graphql only because there `name` means "the GraphQL field name the compiler derived",
a *compiler* concept leaking into a surface that claims to be provider-neutral.

**`ClassProperty` now carries `name: String!`.** The argument round-trips properly:
enumerate `_meta.fields`, read `name`, pass it straight back to `field(name:)`.

### What this provider puts in `name`, and why it has to say so

The contract can require the field but cannot say what a *hand-written* provider should
put in it — "the name the compiler derived" means nothing where nothing is derived. So
each provider states its own rule. **This one serves the property IRI's local name:**

| `property.uri` | `name` |
| --- | --- |
| `https://metro.example/onto#platformCount` | `platformCount` |
| `https://geo.example/onto#inZone` | `inZone` |

`_meta.field(name:)` matches **that exact value and nothing else** — passing the full IRI
returns null. Accepting extra aliases would make "the value `fields` publishes" stop
being the whole answer, which is the property worth having.

The one caveat: local names are not globally unique, so two properties from different
namespaces with the same local name would collide on one class. This dataset has none;
a provider whose ontology does should serve the curie (`geo:inZone`) instead — which the
contract now makes derivable, since `_meta.curie` and `Query.ontologies` are both public.

---

## `_meta.curie` by hand — the second verdict

`curie: String!` is the compact display form of the entity's IRI: `metro:northgate` for
`https://metro.example/onto#northgate`. Like `title`, it is **non-null**, so it is a
totality obligation.

**Verdict: not awkward — eight lines — but only because the dataset was honest about its
namespaces.** The implementation is:

> the declared prefix of the **longest** namespace the IRI starts with, plus the
> remainder; the whole IRI if nothing matches.

Three things are worth reporting:

1. **It resolves against `dataset.ontologies` — the very prefix/namespace pairs
   `Query.ontologies` publishes.** So a client can derive exactly the same string itself;
   the field is a convenience, never a secret. There is a test that does precisely that
   derivation and asserts it matches. A `curie` computed from anything a client cannot
   see would be a much worse field.
2. **Longest-match matters.** First-match would let a namespace shadow a longer one that
   extends it. That is two words of code, but getting it wrong is silent.
3. **It forced a real dataset change, and that is the interesting part.** Instance IRIs
   originally lived at `https://metro.example/stop/…` while the ontology lived at
   `https://metro.example/onto#…`. That is normal RDF practice, but it means **instances
   are in no declared namespace** and every curie would have degraded to the full IRI.
   Serving `curie` well is therefore a constraint on how a provider *names its data*, not
   just on how it answers a field. Instances moved into the declared namespaces, and a
   `geo:Zone` class with real instances was added so that entities genuinely span two
   prefixes — otherwise an implementation that hardcoded `metro:` would have passed every
   test. The totality gate asserts that more than one prefix appears across the dataset.

Edge cases, all gated: an IRI whose local name is empty compacts to a bare `metro:`; the
embeddable, having no IRI of its own, answers its **GraphQL type name** (`GeoPoint`).
That last one is the contract's own third tier, quoted: "for a value with no IRI at all
(an embedded blank node) — the GraphQL type name". Compacting the embeddable's CLASS
instead (`geo:GeoPoint`) reads better in isolation and is the wrong answer; a provider
whose job is to demonstrate the contract does not get to serve a nicer one. The typename
tier is also the tail `_meta.title` falls back to, so the two agree.

---

## Slots by hand

Every node answers the same eight questions — `label`, `category`, `description`, `facts`,
`location`, `parent`, `status`, `version` — from rules kept in the data. A class states them in
`rules`, each naming a property by IRI, exactly as a graph states them with the `graphql:…From`
terms; a subclass inherits them and the nearest class wins, by distance through `superclasses`,
the lesser IRI winning a tie. A rule heads its slot's chain and a
standard-vocabulary default follows it (`skos:broader` then `dcterms:isPartOf` for `parent`,
`owl:versionInfo` for `version`, `rdfs:comment`, `skos:definition` and `dcterms:description` for
`description`).

All of it is in `src/lib/provider/rules.ts`, and nothing there knows a metro term: a class added
to the dataset gets every slot with no code change. `facts` is the class's single-valued datatype
properties with a value, by local name, without the ones that answered `label` and
`description`; `selectFactProperties` is the one place presentation hints would change that
order.

`description` answers its text with the things it links to (`src/lib/provider/links.ts`): the
targets of its first 100 Markdown links and autolinks, read as written or percent-decoded, as an
IRI or a compact name, that name an entity or a class. `search` reads each entity's label and
description through the same functions, ranks the matches as the contract states, and pages them
like the TBox lists: 50 by default, at most 100.

---

## The gate

- `src/testing/integration/contract.test.ts` checks the provider's SDL with `satisfiesContract`,
  runs `checkContractFields` (every field of every contract type, executed), and serves the
  contract's conformance corpus, converted to a dataset, through `checkCorpusSlots`,
  `checkCorpusSearch` and `checkCorpusLists`: the engine answers the same corpus identically in
  the contract's own tests.
- `src/testing/integration/lensOperations.test.ts` runs the documentation site's four core lens
  operations, kept as documents in `src/testing/lensOperations/`, and pages through one, checking
  that every cursor is the IRI it pages over.
- `src/testing/integration/slots.test.ts` asks every entity for every slot, pins the answers the
  network's rules and the defaults give, and adds a class to the dataset to show it gets all
  eight slots with no code change.

---

## Running it

```bash
bun run serve                       # http://127.0.0.1:5176/graphql, with GraphiQL
NODE_ENV=production bun run serve   # no GraphiQL, no CORS
bun run check                       # biome + tsc --noEmit + webarchitect
bun run test                        # vitest with 100% coverage thresholds
```

The HTTP handler is deliberately not ke-graphql's `createGraphQLHandler`: reusing it would
contradict the premise that this contract is implementable without pragma's machinery.
