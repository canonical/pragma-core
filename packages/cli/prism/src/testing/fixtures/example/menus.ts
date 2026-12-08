/**
 * The example distribution's tier-scoped noun: menus, placed in regions whose
 * names are paths (`europe/spain` sits under `europe`). It is here so the
 * kernel's scoping and ranking features run end to end on the suite's own
 * distribution: tier scope (`tierScope`, with a base region), scope-weighted
 * lookup ranking (`scopeWeight` with `falloff`), a fixed-count sample
 * (`fixedCount`) and an expand cell blank on the entity's own row
 * (`blankWhenSelf`).
 */

import type { PackDefinition } from "../../../kernel/packs/types.js";

/** The regions, the menus placed in them, and the courses they serve. */
export const MENU_TTL = `
@prefix ex: <https://example.com/recipes#> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

ex:Region a owl:Class .
ex:regionName a owl:DatatypeProperty ; rdfs:domain ex:Region ; rdfs:range xsd:string .
ex:Menu a owl:Class .
ex:Course a owl:Class .
ex:menuName a owl:DatatypeProperty ; rdfs:domain ex:Menu ; rdfs:range xsd:string .
ex:region a owl:ObjectProperty ; rdfs:domain ex:Menu ; rdfs:range ex:Region .
ex:course a owl:ObjectProperty ; rdfs:domain ex:Menu ; rdfs:range ex:Course .
ex:courseName a owl:DatatypeProperty ; rdfs:domain ex:Course ; rdfs:range xsd:string .
ex:firstServedIn a owl:ObjectProperty ; rdfs:domain ex:Course ; rdfs:range ex:Menu .

ex:world a ex:Region ; ex:regionName "world" .
ex:europe a ex:Region ; ex:regionName "europe" .
ex:spain a ex:Region ; ex:regionName "europe/spain" .

ex:menu.tasting a ex:Menu ; ex:menuName "Tasting" ; ex:region ex:world ;
  ex:course ex:course.soup .
ex:menu.brunch a ex:Menu ; ex:menuName "Brunch" ; ex:region ex:europe ;
  ex:course ex:course.pancakes .
ex:menu.tapas a ex:Menu ; ex:menuName "Tapas" ; ex:region ex:spain ;
  ex:course ex:course.croquetas , ex:course.soup .
ex:menu.tasting-spain a ex:Menu ; ex:menuName "Tasting" ; ex:region ex:spain ;
  ex:course ex:course.croquetas .

ex:course.soup a ex:Course ; ex:courseName "Cold soup" ; ex:firstServedIn ex:menu.tasting .
ex:course.pancakes a ex:Course ; ex:courseName "Pancakes" ; ex:firstServedIn ex:menu.brunch .
ex:course.croquetas a ex:Course ; ex:courseName "Croquetas" ; ex:firstServedIn ex:menu.tapas .
`;

/** The `menu` noun over {@link MENU_TTL}. */
export const menuPack: PackDefinition = {
  noun: "menu",
  description: "List the menus.",
  useWhen: "when asked which menus a region serves",
  tierScope: {
    type: "ex:Region",
    via: "ex:region",
    by: "ex:regionName",
    base: "ex:world",
  },
  list: {
    query: [
      "SELECT ?uri ?name ?region WHERE {",
      "  ?uri a ex:Menu ;",
      "       ex:menuName ?name ;",
      "       ex:region/ex:regionName ?region .",
      "}",
      "ORDER BY ?name ?region",
    ].join("\n"),
    columns: [
      { field: "uri", label: "IRI" },
      { field: "name", label: "Name" },
      { field: "region", label: "Region" },
    ],
  },
  lookup: {
    source: "sparql",
    by: "ex:menuName",
    type: "ex:Menu",
    useWhen: "when asked what one menu serves",
    example: { name: ["Tapas", "Brunch"] },
    // Two menus share the name "Tasting"; the shallower region ranks first.
    scopeWeight: { via: "ex:region", by: "ex:regionName", falloff: 0.5 },
    fields: [
      { name: "region", property: "ex:region/ex:regionName", label: "Region" },
    ],
    expand: [
      {
        name: "courses",
        heading: "Courses",
        relation: "ex:course",
        level: "detailed",
        select: [
          { name: "course", property: "ex:courseName" },
          // Blank where the course was first served on this very menu.
          {
            name: "from",
            property: "ex:firstServedIn/ex:menuName",
            blankWhenSelf: true,
          },
        ],
      },
    ],
    disclosure: {
      levels: ["summary", "standard", "detailed"],
      default: "summary",
    },
    sample: {
      fixedCount: true,
      useWhen:
        "before your first menu query, to see what a menu record looks like",
    },
  },
};
