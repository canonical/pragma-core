# @canonical/catalogue-example

A small knowledge-graph package to learn from and test against: a product catalogue of 41 invented records, written in a subset of the [Schema.org](https://schema.org) vocabulary, with the shapes the records meet and the rules that say how each record is shown. It is the graph the documentation and the tutorial for serving and checking a graph package are written on.

The package is private. It is never published to npm, and it is not one of the packs the `pragma` command-line tool reads its design-system graph from.

## Layout

| Path | Contents |
|---|---|
| `prism.json` | The manifest: name, version, the three folders and the dependencies (none). |
| `definitions/schema.ttl` | The Schema.org subset, as published. |
| `definitions/engine.ttl` | What the knowledge engine needs to see those classes and properties. |
| `definitions/rules.ttl` | Which property answers each display slot, per class. |
| `definitions/shapes.ttl` | The SHACL shapes: what a valid record is, and the order its facts are shown in. |
| `definitions/NOTICE.md` | The licences of the files in `definitions/`. |
| `data/` | The records, one file per class. |
| `skills/` | Empty: the catalogue ships no skills. |
| `src/catalogue.test.ts` | The package's tests. |

The manifest writes out the three folder names although each is the default (`definitions`, `data`, `skills`), so the file documents the layout. Its `version` is the graph package's own, apart from the workspace version in `package.json`.

## The vocabulary

The subset is taken from Schema.org version 30.1 (released 2026-09-16): every triple the release states about each term, unchanged. Schema.org says where a property is used with `schema:domainIncludes` and `schema:rangeIncludes`; those stay as published, and `engine.ttl` adds `owl:Class`, `owl:ObjectProperty`, `owl:DatatypeProperty`, and `rdfs:domain` and `rdfs:range` where a single class is unambiguous. `sku`, `category`, `brand` and `review` are used on more than one record class, so they have no `rdfs:domain`.

- Record classes: `Product`, `ProductGroup`, `Brand`, `Organization`, `Offer`, `Review`.
- Their superclasses, so every `rdfs:subClassOf` lands on a defined class: `Thing`, `Intangible`, `CreativeWork`, `Enumeration`.
- `ItemAvailability` and its twelve members: `BackOrder`, `Discontinued`, `InStock`, `InStoreOnly`, `LimitedAvailability`, `MadeToOrder`, `OnlineOnly`, `OutOfStock`, `PreOrder`, `PreSale`, `Reserved`, `SoldOut`.
- Properties: `name`, `description`, `sku`, `category`, `releaseDate`, `brand`, `manufacturer`, `isVariantOf`, `hasVariant`, `offers`, `seller`, `price`, `priceCurrency`, `availability`, `validFrom`, `review`, `itemReviewed`, `reviewBody`, `reviewRating`, `isRelatedTo`, `isSimilarTo`.

None of these terms is pending or in an extension in version 30.1. One use differs from the published range: Schema.org's range for `reviewRating` is `Rating`, a nested record. The catalogue writes the rating as text, `"4 out of 5"`, so every record stays a named thing; the [Schema.org data model](https://schema.org/docs/datamodel.html) accepts text where a Thing is expected: 'In the spirit of "some data is better than none", search engines will often accept this markup and do the best we can.'

## Slots

Every record answers the same eight questions, its slots: label, category, description, facts, location, parent, status and version. `category` is the label of the record's class. `facts` are the record's literal values, named and ordered by `sh:name`, `sh:order` and `sh:group` in `shapes.ttl`. The rest are read from the property `rules.ttl` names for the class, with the `graphql:` terms `titleFrom`, `commentFrom`, `locationFrom`, `parentFrom`, `statusFrom` and `versionFrom`. A rule on a class holds for its subclasses, so the two rules on `schema:Thing` give every record its label and description. A dash is an empty slot, shown on purpose.

| Class | Label | Description | Location | Parent | Status | Version | Facts, in order |
|---|---|---|---|---|---|---|---|
| `Product` | `name` | `description` | — | `isVariantOf` | — | `releaseDate` | SKU, Category, Released |
| `ProductGroup` | `name` | `description` | — | — (no `isVariantOf`) | — | — (no `releaseDate`) | Category |
| `Brand` | `name` | `description` | — | — | — | — | — |
| `Organization` | `name` | `description` | — | — | — | — | — |
| `Offer` | `name` | — | `seller` | — | `availability` | — | Seller's SKU, Price, Currency, Valid from |
| `Review` | `name` | `reviewBody` | — | `itemReviewed` | — | — | Rating |

An offer's location is its seller, the party where the offer is taken up. A product has no location: its brand and manufacturer are who it comes from, not where it is, so they stay connections. `ProductGroup` inherits the product rules but has neither property, which shows a rule falling to an empty slot. `Review` states its own `commentFrom`, which wins over the one on `Thing`.

`graphql:titleFrom` and `graphql:commentFrom` are read by `@canonical/ke-graphql` today. `locationFrom`, `parentFrom`, `statusFrom` and `versionFrom`, and the reading of shape hints into facts, are proposed and not yet read; the statements are plain triples and wait for them.

## The records

| Class | Records | Files |
|---|---|---|
| `Brand` | 3 | `data/brands.ttl` |
| `Organization` | 2: a manufacturer and a seller | `data/organizations.ttl` |
| `ProductGroup` | 3 | `data/groups.ttl` |
| `Product` | 15, five variants of each group | `data/products.ttl` |
| `Offer` | 12, across seven availability values, in two currencies | `data/offers.ttl` |
| `Review` | 6 | `data/reviews.ttl` |

Every name is invented. Every record is named under `https://example.com/catalogue/`, a domain reserved for documentation, and none is a blank node. Labels are in English; the groups, two products, a review and a brand description also carry French (`@fr`).

## Loading it

With `@canonical/ke`:

```typescript
import { createStore, sparql } from "@canonical/ke";

const store = await createStore({
  sources: ["definitions/schema.ttl", "definitions/engine.ttl", "definitions/rules.ttl", "data/*.ttl"],
  prefixes: { schema: "https://schema.org/" },
});

const offers = await store.query(
  sparql`SELECT ?name ?availability WHERE { ?offer a schema:Offer ; schema:name ?name ; schema:availability ?availability }`,
);

const report = await store.validate({ shapes: ["definitions/shapes.ttl"] });
// report.conforms === true
```

## Tests

`bun run test` checks that the manifest has exactly its six keys and names folders that exist; that every Turtle file parses; that the definitions are the stated subset and type every term for the engine; that the rules join a defined class to a defined property with a rule term; that the data uses only defined classes and properties, names every record, gives each an English name, points every reference at a record or an availability value, and states each inverse pair both ways; the count per class; and that the records meet the shapes with no violation, through `store.validate()`, while a broken record is reported.

The slots themselves are not tested here: the rules are read by the engine's own tests once it reads them.

## Licence

Vocabulary terms derived from Schema.org (https://schema.org), version 30.1, © the Schema.org sponsors, used under CC BY-SA 3.0 (https://creativecommons.org/licenses/by-sa/3.0/). Modified: subset extracted. This file is distributed under the same licence.

That applies to `definitions/schema.ttl`. The records, shapes, rules, engine statements and tests are under the repository's licence, LGPL-3.0. [`definitions/NOTICE.md`](definitions/NOTICE.md) says which file is under which.
