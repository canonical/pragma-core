# @canonical/catalogue-example

A small knowledge-graph package to learn from and test against: a product catalogue of 42 invented records, written in a subset of the [Schema.org](https://schema.org) vocabulary, with the shapes the records meet and the rules that say how each record is shown. It is the graph the documentation and the tutorial for serving and checking a graph package are written on.

The package is private. It is never published to npm, and it is not one of the packs the `pragma` command-line tool reads its design-system graph from.

## Layout

| Path | Contents |
|---|---|
| `prism.json` | The manifest: name, version, the three folders and the dependencies (none). |
| `definitions/schema.ttl` | The Schema.org subset, as published. |
| `definitions/engine.ttl` | Schema.org in the terms the knowledge engine reads: statements true of Schema.org as a whole. |
| `definitions/catalogue.ttl` | Narrowings of Schema.org terms for this catalogue only, so the engine can place each property on a class. |
| `definitions/rules.ttl` | Which property answers each display slot, per class. |
| `definitions/shapes.ttl` | The SHACL shapes: what a valid record is, and the order its facts are shown in. |
| `definitions/NOTICE.md` | The licences of the files in `definitions/` and `data/`. |
| `data/` | The records, one file per kind. |
| `skills/` | Empty: the catalogue ships no skills. |
| `src/catalogue.test.ts` | The package's tests. |

The manifest writes out the three folder names although each is the default (`definitions`, `data`, `skills`), so the file documents the layout. Its `version` is the graph package's own, apart from the workspace version in `package.json`.

## The vocabulary

The subset is taken from Schema.org version 30.1 (released 2026-09-16): every triple the release states about each term, unchanged, 384 in all. A test holds their hash.

- Record classes: `Product`, `ProductGroup`, `Brand`, `Organization`, `Offer`, `Review`; and `Rating`, held inside a review rather than as a record of its own.
- Their Schema.org superclasses: `Thing`, `Intangible`, `CreativeWork`, `Enumeration`. Three `rdfs:subClassOf` statements also name classes of the OMG Commons vocabulary (`Classifier` for `Brand` and `ProductGroup`, `Collection` for `ProductGroup`), which the release does not define and neither does this package.
- `ItemAvailability` and its twelve members: `BackOrder`, `Discontinued`, `InStock`, `InStoreOnly`, `LimitedAvailability`, `MadeToOrder`, `OnlineOnly`, `OutOfStock`, `PreOrder`, `PreSale`, `Reserved`, `SoldOut`.
- 29 properties: `name`, `description`, `sku`, `category`, `releaseDate`, `size`, `color`, `brand`, `manufacturer`, `isVariantOf`, `hasVariant`, `variesBy`, `offers`, `itemOffered`, `seller`, `price`, `priceCurrency`, `availability`, `validFrom`, `eligibleRegion`, `review`, `itemReviewed`, `reviewBody`, `reviewRating`, `ratingValue`, `bestRating`, `isRelatedTo`, `isSimilarTo`, `address`.

None of these terms is pending or in an extension in version 30.1.

Schema.org says where a property is used with `schema:domainIncludes` and `schema:rangeIncludes`, which stay as published. The engine reads `owl:Class`, `owl:ObjectProperty`, `owl:DatatypeProperty`, `rdfs:domain` and `rdfs:range`, so two files add them:

- `engine.ttl` holds only what is true of Schema.org as a whole. A property's kind is stated when every class in its range is a data type, or every one a class of things. Its `rdfs:domain` and `rdfs:range` are the nearest Schema.org class that covers every published class: `manufacturer` runs from `Product` to `Organization`, `brand` from `Thing` to `Thing` (its range is `Brand` or `Organization`), and `offers` and `itemOffered` are inverses.
- `catalogue.ttl` narrows terms for this catalogue: a seller is an `Organization` here, though Schema.org also allows a `Person`; `offers` is on a `Product`, though Schema.org lists eight classes; `category` and `review` are on a `Product`. Each line names what Schema.org really allows, and a catalogue that uses more removes the line.

The engine reads one domain and one range per property: with two, it puts the field on both classes and takes whichever range it reads first. So every property has at most one of each across the two files, and where `catalogue.ttl` narrows, `engine.ttl` leaves the statement to it. `sku` and `brand` occur on more than one class of record (offers and products; products and organisations), so they keep the true domain `Thing` and the engine offers them on every class. That is why every class, a brand or a rating included, shows `sku` and `brands` fields: `Thing` is what Schema.org's own domains for them add up to, and narrowing to the two classes used here would take two `rdfs:domain` statements, which mean their intersection.

`catalogue.ttl` also gives `name`, `description` and `reviewBody` the range `rdf:langString`, since every such value here is tagged with its language; the engine does not know that datatype yet and reports it (`B003`) while mapping it to `String`. With that range and the shapes' `sh:datatype rdf:langString` and `sh:uniqueLang true`, the engine gives each of the three fields a `lang` argument: `name` answers in English, `name(lang: "fr")` in French, and a language with no value, such as `name(lang: "de")`, falls back to English. `catalogue.ttl` also makes a field a list wherever a record holds, or may hold, several untagged values: `category`, `variesBy` and `eligibleRegion`. A single field would return only one of them.

## Slots

Every record answers the same eight questions, its slots: label, category, description, facts, location, parent, status and version. `category` is the label of the record's class. The others are read from the property `rules.ttl` names for the class, with the `graphql:` terms `titleFrom`, `commentFrom`, `locationFrom`, `parentFrom`, `statusFrom` and `versionFrom`. A rule on a class holds for its subclasses, so the two rules on `schema:Thing` give every record its label and description.

`facts` are the record's single-valued literal values other than its label and description; a list field is not a fact. Today they are the first three by field name; once the contract's slots are available, the facts follow the ordering hints (`sh:order`, `sh:name`, `sh:group`) in `shapes.ttl`. A release date is a fact as well as a product's version, and an organisation's address is a fact as well as its location.

| Class | Label | Description | Location | Parent | Status | Version | Facts by field name (first three) | Facts by shape order |
|---|---|---|---|---|---|---|---|---|
| `Product` | `name` | `description` | — | `isVariantOf` | — | `releaseDate` | color, releaseDate, size | SKU, Size, Colour, Released |
| `ProductGroup` | `name` | `description` | — | — | — | — | — | — |
| `Brand` | `name` | `description` | — | — | — | — | — | — |
| `Organization` | `name` | `description` | `address` | — | — | — | address | Address |
| `Offer` | `name` | — | `eligibleRegion` | `itemOffered` | `availability` | — | price, priceCurrency, sku | Seller's SKU, Price, Currency, Valid from |
| `Review` | `name` | `reviewBody` | — | `itemReviewed` | — | — | — | — |

A rating has no slots: it is an embedded value (`graphql:embeddable true` on `schema:Rating`), with no IRI and no page, and is read inline as a review's `reviewRating { ratingValue bestRating }`.

A dash is an empty slot, shown on purpose. `ProductGroup` inherits the product rules but has neither property, so its parent and version are empty. `Review` states its own `commentFrom`, which wins over the one on `Thing`. A brand fills only its label and description: no core Schema.org term on `Brand` answers a location, parent, status or version.

`graphql:titleFrom` and `graphql:commentFrom` are read by `@canonical/ke-graphql` today. `locationFrom`, `parentFrom`, `statusFrom` and `versionFrom` are proposed and not yet read, and the shapes' ordering hints are read into slots and facts once the contract's slots are available; the compiler reports each of those statements as an unrecognised term (`A004`) and ignores it.

## The records

| Class | Records | File |
|---|---|---|
| `Brand` | 3 | `data/brands.ttl` |
| `Organization` | 2: a manufacturer and a seller | `data/organizations.ttl` |
| `ProductGroup` | 3, each naming what its variants vary by | `data/groups.ttl` |
| `Product` | 15, five variants of each group, with a size or a colour | `data/products.ttl` |
| `Offer` | 12, across eight availability values, in two currencies | `data/offers.ttl` |
| `Review` | 7 | `data/reviews.ttl` |
| `Rating` | 7, one inside each review, not counted as records; one is a half star (4.5 out of 5) | `data/reviews.ttl` |

Every name is invented. Every record is named under `https://example.com/catalogue/`, a domain reserved for documentation. The one exception to naming every node is a review's rating, a blank node marked embeddable: a value with no page of its own. Labels are in English; the groups, two products, a review and a brand description also carry French (`@fr`). Two products have no description, on purpose: the shapes report each as a warning. The report then has no violation, so a check that counts violations passes, while its `conforms` is false under SHACL's rule, which counts every result.

## Loading it

With `@canonical/ke`, from a module in the package's folder:

```typescript
import { createStore, sparql } from "@canonical/ke";
import { loadEngine, readSources } from "@canonical/ke/node";

const cwd = import.meta.dirname;

const store = await createStore({
  engine: await loadEngine(),
  sources: readSources({
    patterns: [
      "definitions/schema.ttl",
      "definitions/engine.ttl",
      "definitions/catalogue.ttl",
      "definitions/rules.ttl",
      "data/*.ttl",
    ],
    cwd,
  }),
  prefixes: { schema: "https://schema.org/" },
});

const offers = await store.query(
  sparql`SELECT ?name ?availability WHERE { ?offer a schema:Offer ; schema:name ?name ; schema:availability ?availability }`,
);

const report = await store.validate({
  shapes: readSources({ patterns: ["definitions/shapes.ttl"], cwd }),
});
// No result is a violation; two are warnings. report.conforms is false,
// because under SHACL every result counts against conformance; pass
// conformanceDisallows: ["http://www.w3.org/ns/shacl#Violation"] to count
// violations only.
```

## Tests

`bun run test` checks that:

- the manifest has exactly its six keys and names folders that exist;
- every Turtle file parses;
- `schema.ttl` holds the 384 triples it was extracted with, by hash;
- the definitions are the stated subset, and type every class and every property exactly once for the engine;
- the rules join a defined class to a defined property with a rule term, and each rule's property occurs on at least one record of its class;
- the data uses only defined classes and properties, names every record, gives each an English name, points every reference at a record or an availability value, and states each declared inverse pair both ways;
- the count per class is as above, and the seven ratings are blank nodes typed `Rating`, written as decimals;
- through `store.validate()`, the records meet the shapes with no violation and exactly the two deliberate warnings, while a broken record is reported;
- through `@canonical/ke-graphql`, the package compiles with its shapes loaded and no error; every value of an untagged field that holds several comes back; a name, a description and a review body answer in the language asked and fall back to English; a brand comes back as a record; each review returns its rating's value and best value as numbers (`Float`), 4.5 for the half-star review; and a product group keeps its `variantOf` field, empty.

The slots themselves are not tested here: the engine will test them once it reads the rules.

## Licence

Vocabulary terms derived from Schema.org (https://schema.org), version 30.1, © the Schema.org sponsors, used under CC BY-SA 3.0 (https://creativecommons.org/licenses/by-sa/3.0/). Modified: subset extracted.

That applies to `definitions/schema.ttl`, which is distributed under CC BY-SA 3.0. Everything else in the package is under the repository's licence, LGPL-3.0. [`definitions/NOTICE.md`](definitions/NOTICE.md) says which file is under which.
