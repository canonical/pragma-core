# @canonical/prism-contract

The data contract between a Prism site and whatever GraphQL provider serves it: the schema a
provider must offer, and a check that answers one question about any provider, *does it satisfy the
contract?*

A Prism site runs against any conformant provider: the schema `@canonical/ke-graphql` compiles from
a graph, or one written by hand. This package is the machine-checkable statement of what
"conformant" means.

## Installation

```bash
bun add @canonical/prism-contract
```

`graphql` is a peer dependency (`^16.11.0 || ^17.0.0-rc.0`): you supply it, and the check builds
both schemas with your copy. See [SDL in, never a schema object](#sdl-in-never-a-schema-object).

## What is in the contract

| Group | Members |
| --- | --- |
| Relay structure | `Node`, `PageInfo`, `NodeConnection`, `NodeEdge` |
| TBox | `Ontology`, `OntologyClass`, `ClassProperty`, `OntologyProperty`, `PropertyKind`, `EntityMeta` |
| Slots | `EntitySlots`, `EntityFact` |
| Root fields | `ontologies`, `ontology`, `ontologyClass`, `ontologyProperty`, `node(id:)` |

`Node` is identity plus self-description and nothing else: the absolute IRI and the `_meta` hatch
every descriptive fact lives behind.

```graphql
interface Node {
  uri: ID!
  _meta: EntityMeta!
}
```

`EntityMeta.title` is total: the provider computes a fallback chain whose tail is the IRI's local
name (`…#Film` answers `"Film"`), then the whole IRI for an IRI that ends in a separator. `label`,
`comment` and `definition` are asserted-only and nullable. `curie` is the display form of `uri`,
never an identity. `OntologyClass` implements `Node`, so classes resolve through `node(id:)`;
`OntologyProperty` does not.

`Query.ontologyClass(uri:)` and `Query.ontologyProperty(uri:)` take `String!`, not `ID!`: they
accept the prefixed convenience form (`"ds:Component"`) as well as the absolute IRI. `node(id:)` is
the strict lookup by absolute IRI.

### Slots

Every node answers the same eight questions, so a site shows any kind of thing with the same few
components and no switch on its type. They sit behind `_meta`, with the other derived values:

```graphql
type EntityMeta {
  # …
  slots: EntitySlots!
}

type EntitySlots {
  label(lang: String = "en"): String!
  category(lang: String = "en"): String!
  description(lang: String = "en"): String
  facts(first: Int = 3): [EntityFact!]!
  location: EntityFact
  parent: EntityFact
  status: EntityFact
  version: EntityFact
}

type EntityFact {
  name: String!
  value(lang: String = "en"): String!
  node: Node
}
```

The rules that fill them live in the graph, as class-to-property terms in the
`https://pragma.canonical.com/graphql#` namespace, read from the node's class or its nearest
ancestor. Where no rule is stated, a standard-vocabulary default answers.

| Slot | Rule | Default with no rule |
| --- | --- | --- |
| `label` | `graphql:titleFrom`, `graphql:labelFrom` | `rdfs:label`, then `skos:prefLabel`, then the local name |
| `category` | none | the `rdfs:label` of the node's most specific class in the requested language (an empty or blank label is no label), else its local name — the same name the class's own `_meta.title` gives |
| `description` | `graphql:commentFrom`, `graphql:definitionFrom` | `rdfs:comment`, then `skos:definition`, then `dcterms:description`, else null |
| `facts` | presentation hints, once providers read them | the single-valued literal properties, in the order of `_meta.fields` (the same on every request and every load), without the ones that answered `label` and `description`, cut to `first` |
| `location` | `graphql:locationFrom` | null |
| `parent` | `graphql:parentFrom` | `skos:broader`, then `dcterms:isPartOf`, else null |
| `status` | `graphql:statusFrom` | null |
| `version` | `graphql:versionFrom` | `owl:versionInfo`, else null |

These are the contract's **required** rules, with the nearest-ancestor rule and its IRI tie-break,
language selection (exact tag, else untagged, else the least tag's), null and cycle behaviour, and,
among several string literals, the least by code-point order of the lexical form. A provider may add
**optional** conveniences of its own: the compiled provider labels a node with no labelling predicate
from its class's own String property named `name`, then `title`, and describes it from one named
`summary`, then `description`.

A slot's rule heads its chain and its default follows, so an instance that lacks the named property
still answers from the default. `EntityFact.name` is the name the property answers to on the node's class,
as `ClassProperty.name` gives it; `EntityFact.value` is total; `EntityFact.node` is the node the value names.
A pointer slot answers with its literal (the least by lexical form among several string literals),
or with the first IRI, in code-point order, that names a node and is not the node itself; an IRI
that names nothing is skipped, so a single- and a multi-valued property read the same way and a
slot never points at nothing. Parents may still form a cycle (a's parent b, b's parent a), so a
client walking `parent` must bound its walk.

### What is deliberately excluded

- **`@defer` / `@stream`.** A provider that does not do incremental delivery is still conformant.
- **Every ontology-derived type** (`Component`, `Job`, …). Those depend on the loaded graph.
- **Provider extension fields** such as `OntologyProperty.acceptanceCriteria`.

The contract names no ontology terms, so it is independent of a provider's field-name prefixing: a
schema compiled with `prefixing: "all"` satisfies it exactly as one compiled with `"none"` does.
Not every compiler option is neutral: `relay: false` withholds `node(id:)`, and a schema compiled
that way fails the contract by exactly that field.

## The check

```ts
import { satisfiesContract } from "@canonical/prism-contract";

const result = satisfiesContract(providerSdl);
// { satisfied: boolean, violations: readonly ContractViolation[] }
```

### Why it is not a diff

A real provider's SDL is a strict superset of the contract, so it always differs textually. The
predicate is semantic subsumption: could every operation legal against the contract also run against
the provider?

```
provider satisfies contract  ⇔  findBreakingChanges(contract, provider).length === 0
                                AND the provider serves each of the contract's
                                operations from a root type of the same name
```

`findBreakingChanges` compares type maps by name and never looks at which type a schema uses as a
root, so a provider that declares `schema { query: RootQuery }` and leaves a conforming but
unreachable `type Query` behind would pass while serving nothing. This package reports that case as
`ROOT_TYPE_MISMATCH`. Of `findDangerousChanges`, only a changed argument default is a violation
(`ARG_DEFAULT_VALUE_CHANGE`): it changes what an omitted argument means, so the same operation asks
a different question. Adding an optional argument or an enum value is dangerous for a client and
legal for a superset provider, and passes.

### SDL in, never a schema object

The check takes the provider's SDL as a string, never a `GraphQLSchema`. A consumer may hold
another graphql copy than this package resolves, and a schema object built by one must never reach
the other; text is the only safe currency across that line, which is why `graphql` is a peer
dependency that accepts either major.

### Failure modes

| Situation | Behaviour |
| --- | --- |
| Provider SDL does not parse | one violation, code `INVALID_SDL` |
| Provider SDL parses but is not a valid schema | one violation per schema error, code `INVALID_SCHEMA` |
| Contract SDL does not parse, or is not a valid schema | throws: the contract is ours, so a broken one is a programmer error |
| Provider is missing or narrows anything | one violation per graphql-js `BreakingChangeType` |
| Provider serves a contract operation from a differently named root type | one violation, code `ROOT_TYPE_MISMATCH` |
| Provider gives a contract argument another default, or none | one violation per argument, code `ARG_DEFAULT_VALUE_CHANGE`, naming the argument and both defaults |

Match on `code`, not on `message`. `code` is typed as `ContractViolationCode`: graphql-js's sixteen
`BreakingChangeType` members, identical in v16 and v17, plus `ARG_DEFAULT_VALUE_CHANGE`,
`INVALID_SDL`, `INVALID_SCHEMA` and `ROOT_TYPE_MISMATCH`. The message is graphql-js's own prose and differs between majors.

## The conformance corpus

Two providers that each satisfy the schema can still answer different slots for the same node.
`CONFORMANCE_CORPUS` is a small graph — classes with rules, properties, nodes — and the slots every
provider must answer for each node: the label and description tiers, languages, the
nearest-ancestor rule and its IRI tie-break, a subclass rule that yields nothing falling back to
the default, a node naming itself, a reference naming nothing, multi-valued properties and lexical
order. The corpus has a required part every provider must answer, and an optional part per
convenience, which a provider checks only when it implements it (`localNameTiers`). They are in the
package's `./testing` entry, for a provider's tests; the main entry keeps
the contract and its check. A provider loads the corpus in its own form and runs:

```ts
import {
  CONFORMANCE_CORPUS,
  checkContractFields,
  checkCorpusSlots,
} from "@canonical/prism-contract/testing";

await checkCorpusSlots(execute); // [] when every required slot matches
await checkCorpusSlots(execute, { optional: ["localNameTiers"] }); // and the option
await checkContractFields(execute, sample); // [] when every contract field answers
```

`execute` takes an operation's text and variables and returns the execution result. A fact's name
is the provider's own: the corpus reads it from the provider's `_meta.fields` and checks that the
facts come by that name, so a provider whose names differ from local names still passes. The engine (`@canonical/ke-graphql`, compiled from the corpus
as Turtle, with the local-name tiers) and the hand-written example (required part only) both run it
in their tests.

## Where the check runs

On the provider's side, never in the compiler: a compiler that carried its own conformance check
would be marking its own homework, so `@canonical/ke-graphql` does not depend on this package.

This package's own tests run the check against small hand-written schemas, against the real
contract with one coordinate changed at a time, and against the emission of
`@canonical/ke-graphql` (a development dependency) over a small graph: in its default
configuration, with `prefixing: "all"` and with `relay: false`, which must fail by exactly
`Query.node`; every field of every contract type, slots included, is then executed against it.
The other implementation, written by hand without the engine, is the private
`packages/engine/prism-graph-example`, which runs the same selection against itself.

## Reading the contract SDL

```ts
import { readContractSdl } from "@canonical/prism-contract";
```

`readContractSdl()` returns the shipped SDL text. It reads the filesystem, and `satisfiesContract`
calls it whenever its `contractSdl` option is omitted, so the package is Node and Bun only. The SDL
lives in `schema/contract.graphql` and is published beside `dist/`.

## Reading the contract shapes

```ts
import { readContractShapes } from "@canonical/prism-contract";
```

`readContractShapes()` returns `schema/shapes.ttl`, published beside the SDL: the SHACL shapes for
what the contract itself defines, true of every graph a provider serves and naming no ontology class.
They cover the slot rules: each `graphql:…From` rule is stated on a class's IRI (not a blank node)
and names a property by its IRI (not a literal), since the contract identifies classes and
properties by their IRIs (`OntologyClass.uri`, `OntologyProperty.uri`). A provider loads them as one
more source of its store, beside its own definitions, and validates with them
(`createStore({ sources: [...definitions, { content: readContractShapes() }], validation: "report" })`).
SHACL is a conjunction, so they only add requirements. They target the subjects of the rules, never a
class, so loading them leaves a schema compiled by `@canonical/ke-graphql` exactly as it was.

## Scripts

| Script | What it does |
| --- | --- |
| `bun run build` | `tsc -p tsconfig.build.json` |
| `bun run check` | biome + `tsc --noEmit` + `webarchitect library` |
| `bun run test` | `vitest run --coverage` |

Coverage thresholds sit at 100%.
