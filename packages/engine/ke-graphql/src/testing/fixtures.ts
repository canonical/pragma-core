/**
 * Self-contained fixtures for the compiler/pipeline/execution tests
 * Each TTL constant is a complete document — TBox + ABox together —
 * that exercises one specific compiler behavior, kept minimal by design;
 * `PREFIXES` is the prefix map the fixture stores share. `DEFERRED_CASES` is
 * the table of deferred operations with the payloads Relay must get for them.
 * They live in one file so a test can pull whichever scenario it needs from a
 * single import.
 * Internal test data only: excluded from the build, never shipped in dist.
 */

import { GRAPHQL } from "../lib/shared/index.js";

export const PREFIXES = {
  ex: "http://example.org/",
  ds: "https://ds.canonical.com/",
  cs: "http://pragma.canonical.com/codestandards#",
};

/** Happy path: one class, two properties, one instance. */
export const MINIMAL_TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

ex:Thing a owl:Class ;
  rdfs:label "Thing" ;
  skos:definition "A concrete thing." .

ex:name a owl:DatatypeProperty ;
  rdfs:domain ex:Thing ;
  rdfs:range xsd:string ;
  rdfs:label "name" .

ex:count a owl:DatatypeProperty ;
  rdfs:domain ex:Thing ;
  rdfs:range xsd:integer ;
  rdfs:label "count" .

ex:widget a ex:Thing ;
  ex:name "Widget" ;
  ex:count 42 .
`;

/** Class hierarchy and interface generation. */
export const INHERITANCE_TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

ex:Entity a owl:Class ; rdfs:label "Entity" .
ex:Tangible a owl:Class ; rdfs:subClassOf ex:Entity ; rdfs:label "Tangible" .
ex:Widget a owl:Class ; rdfs:subClassOf ex:Tangible ; rdfs:label "Widget" .
ex:Gadget a owl:Class ; rdfs:subClassOf ex:Tangible ; rdfs:label "Gadget" .

ex:name a owl:DatatypeProperty ; rdfs:domain ex:Entity ; rdfs:range xsd:string .
ex:weight a owl:DatatypeProperty ; rdfs:domain ex:Tangible ; rdfs:range xsd:integer .
ex:color a owl:DatatypeProperty ; rdfs:domain ex:Widget ; rdfs:range xsd:string .

ex:w1 a ex:Widget ; ex:name "Alpha" ; ex:weight 10 ; ex:color "red" .
ex:g1 a ex:Gadget ; ex:name "Beta" ; ex:weight 5 .
`;

/** Inverse pair: forward/inverse placement, irregular plural. */
export const INVERSE_TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

ex:Parent a owl:Class ; rdfs:label "Parent" .
ex:Child a owl:Class ; rdfs:label "Child" .

ex:hasChild a owl:ObjectProperty ;
  rdfs:domain ex:Parent ; rdfs:range ex:Child ;
  owl:inverseOf ex:childOf .

ex:childOf a owl:ObjectProperty , owl:FunctionalProperty ;
  rdfs:domain ex:Child ; rdfs:range ex:Parent .

ex:name a owl:DatatypeProperty ;
  rdfs:domain ex:Parent ; rdfs:range xsd:string .

# Data asserts ONLY the childOf direction — hasChild resolution must find
# the children via the reverse assertions (the dual-direction inverse rule:
# each side resolves the union of forward and reverse assertions).
ex:p1 a ex:Parent ; ex:name "Alice" .
ex:c1 a ex:Child ; ex:childOf ex:p1 .
ex:c2 a ex:Child ; ex:childOf ex:p1 .
`;

/** Embedded blank-node types. */
export const BLANK_NODES_TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

ex:Standard a owl:Class ; rdfs:label "Standard" .
ex:Example a owl:Class ; rdfs:label "Example" .

ex:title a owl:DatatypeProperty ; rdfs:domain ex:Standard ; rdfs:range xsd:string .
ex:hasExample a owl:ObjectProperty ; rdfs:domain ex:Standard ; rdfs:range ex:Example .
ex:code a owl:DatatypeProperty ; rdfs:domain ex:Example ; rdfs:range xsd:string .
ex:language a owl:DatatypeProperty ; rdfs:domain ex:Example ; rdfs:range xsd:string .

ex:s1 a ex:Standard ;
  ex:title "Use const" ;
  ex:hasExample [
    a ex:Example ;
    ex:code "const x = 1;" ;
    ex:language "typescript"
  ] , [
    a ex:Example ;
    ex:code "const y = 2;"
  ] .
`;

/** Domainless property (no rdfs:domain — assigned to every class in its namespace). */
export const DOMAINLESS_TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .

ex:Foo a owl:Class ; rdfs:label "Foo" .
ex:Bar a owl:Class ; rdfs:label "Bar" .

ex:label a owl:DatatypeProperty ; rdfs:domain ex:Foo ; rdfs:range xsd:string .
ex:description a owl:DatatypeProperty ; rdfs:range xsd:string .

ex:f1 a ex:Foo ; ex:label "foo" ; ex:description "a foo" .
ex:b1 a ex:Bar ; ex:description "a bar" .
`;

/** Synthetic triggers for the V-series diagnostics. */
export const EDGE_CASES_TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .

# boolean-as-string
ex:Item a owl:Class .
ex:active a owl:DatatypeProperty ; rdfs:domain ex:Item ; rdfs:range xsd:boolean .
ex:i1 a ex:Item ; ex:active "true" .

# self-referential relationship
ex:extends a owl:ObjectProperty ; rdfs:domain ex:Item ; rdfs:range ex:Item .
ex:i2 a ex:Item ; ex:extends ex:i2 .

# language-tagged literal
ex:label a owl:DatatypeProperty ; rdfs:domain ex:Item ; rdfs:range xsd:string .
ex:i3 a ex:Item ; ex:label "Tagged"@en .

# annotation property on rdf:Property
ex:guidance a owl:AnnotationProperty ; rdfs:domain rdf:Property ; rdfs:range xsd:string .
ex:active ex:guidance "Must be boolean" .

# custom datatype
ex:Version a rdfs:Datatype ; owl:onDatatype xsd:string .
ex:ver a owl:DatatypeProperty ; rdfs:domain ex:Item ; rdfs:range ex:Version .
ex:i4 a ex:Item ; ex:ver "1.0.0" .

# cross-vocabulary subClassOf
ex:Category a owl:Class ; rdfs:subClassOf skos:Concept .
ex:c1 a ex:Category .

# empty string value
ex:summary a owl:DatatypeProperty ; rdfs:domain ex:Item ; rdfs:range xsd:string .
ex:i5 a ex:Item ; ex:summary "" .

# V012 — SHACL sh:in enum constraint
ex:ItemShape a sh:NodeShape ;
  sh:targetClass ex:Item ;
  sh:property [
    sh:path ex:mode ;
    sh:in ("fast" "slow" "auto") ;
  ] .
ex:mode a owl:DatatypeProperty ; rdfs:domain ex:Item ; rdfs:range xsd:string .

# V014 — ABox predicate not declared in the TBox
ex:i6 a ex:Item ; ex:undeclaredThing "x" .

# V005 — functional property with multiple values
ex:rank a owl:DatatypeProperty , owl:FunctionalProperty ;
  rdfs:domain ex:Item ; rdfs:range xsd:integer .
ex:i7 a ex:Item ; ex:rank 1 , 2 .
`;

/** SHACL cardinality, sh:or XOR, maxCount 0. */
export const SHACL_TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .

ex:Spec a owl:Class . ex:Hop a owl:Class . ex:Sw a owl:Class .

ex:root a owl:ObjectProperty ; rdfs:domain ex:Spec ; rdfs:range ex:Hop .
ex:hopTarget a owl:ObjectProperty ; rdfs:domain ex:Hop ; rdfs:range ex:Spec .
ex:hopSwitch a owl:ObjectProperty ; rdfs:domain ex:Hop ; rdfs:range ex:Sw .
ex:legacy a owl:DatatypeProperty ; rdfs:domain ex:Spec ; rdfs:range xsd:string .

ex:SpecShape a sh:NodeShape ; sh:targetClass ex:Spec ;
  sh:property [ sh:path ex:root ; sh:minCount 1 ; sh:maxCount 1 ] ;
  sh:property [ sh:path ex:legacy ; sh:maxCount 0 ] .

ex:HopShape a sh:NodeShape ; sh:targetClass ex:Hop ;
  sh:or (
    [ sh:property [ sh:path ex:hopTarget ; sh:minCount 1 ; sh:maxCount 1 ] ;
      sh:property [ sh:path ex:hopSwitch ; sh:maxCount 0 ] ]
    [ sh:property [ sh:path ex:hopTarget ; sh:maxCount 0 ] ;
      sh:property [ sh:path ex:hopSwitch ; sh:minCount 1 ; sh:maxCount 1 ] ]
  ) .

ex:s1 a ex:Spec . ex:h1 a ex:Hop . ex:sw1 a ex:Sw .
`;

/** Realistic ds: subset: hierarchy, inverses, blank nodes, booleans. */
export const DS_REALISTIC_TTL = `
@prefix ds: <https://ds.canonical.com/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

ds:Entity a owl:Class ; rdfs:label "Entity" .
ds:UIElement a owl:Class ; rdfs:subClassOf ds:Entity ; rdfs:label "UIElement" .
ds:UIBlock a owl:Class ; rdfs:subClassOf ds:UIElement ; rdfs:label "UIBlock" .
ds:Component a owl:Class ; rdfs:subClassOf ds:UIBlock ; rdfs:label "Component" ;
  skos:definition "A reusable UI component." .
ds:Subcomponent a owl:Class ; rdfs:subClassOf ds:UIBlock ; rdfs:label "Subcomponent" .
ds:Modifier a owl:Class ; rdfs:subClassOf ds:UIElement ; rdfs:label "Modifier" .
ds:ModifierFamily a owl:Class ; rdfs:subClassOf ds:UIElement ; rdfs:label "ModifierFamily" .
ds:Tier a owl:Class ; rdfs:subClassOf ds:Entity ; rdfs:label "Tier" .
ds:Property a owl:Class ; rdfs:subClassOf ds:Entity ; rdfs:label "Property" .
ds:ImplementationObject a owl:Class ; rdfs:subClassOf ds:Entity ; rdfs:label "ImplementationObject" .

ds:name a owl:DatatypeProperty ; rdfs:domain ds:Entity ; rdfs:range xsd:string ;
  rdfs:label "name" ; skos:definition "Display name." .
ds:summary a owl:DatatypeProperty ; rdfs:domain ds:Entity ; rdfs:range xsd:string .
ds:tier a owl:ObjectProperty , owl:FunctionalProperty ;
  rdfs:domain ds:UIBlock ; rdfs:range ds:Tier .
ds:hasModifierFamily a owl:ObjectProperty ;
  rdfs:domain ds:UIBlock ; rdfs:range ds:ModifierFamily .
ds:hasSubcomponent a owl:ObjectProperty ;
  rdfs:domain ds:Component ; rdfs:range ds:Subcomponent ;
  owl:inverseOf ds:parentComponent .
ds:parentComponent a owl:ObjectProperty , owl:FunctionalProperty ;
  rdfs:domain ds:Subcomponent ; rdfs:range ds:Component .
ds:modifierFamily a owl:ObjectProperty , owl:FunctionalProperty ;
  rdfs:domain ds:Modifier ; rdfs:range ds:ModifierFamily ;
  owl:inverseOf ds:hasModifier .
ds:hasModifier a owl:ObjectProperty ;
  rdfs:domain ds:ModifierFamily ; rdfs:range ds:Modifier .
ds:hasProperty a owl:ObjectProperty ;
  rdfs:domain ds:UIBlock ; rdfs:range ds:Property .
ds:propertyType a owl:DatatypeProperty ; rdfs:domain ds:Property ; rdfs:range xsd:string .
ds:optional a owl:DatatypeProperty , owl:FunctionalProperty ;
  rdfs:domain ds:Property ; rdfs:range xsd:boolean .
ds:standalone a owl:DatatypeProperty , owl:FunctionalProperty ;
  rdfs:domain ds:Subcomponent ; rdfs:range xsd:boolean .
ds:implementsBlock a owl:ObjectProperty , owl:FunctionalProperty ;
  rdfs:domain ds:ImplementationObject ; rdfs:range ds:UIBlock .

ds:acceptanceCriteria a owl:AnnotationProperty ;
  rdfs:domain <http://www.w3.org/1999/02/22-rdf-syntax-ns#Property> ;
  rdfs:range xsd:string .
ds:name ds:acceptanceCriteria "Must be a human-readable display name." .

ds:global a ds:Tier ; ds:name "global" .

ds:global.component.button a ds:Component ;
  ds:name "Button" ;
  ds:summary "Primary action trigger." ;
  ds:tier ds:global ;
  ds:hasModifierFamily ds:modifier_family.importance ;
  ds:hasSubcomponent ds:global.subcomponent.button_icon ;
  ds:hasProperty [
    a ds:Property ;
    ds:name "disabled" ;
    ds:propertyType "boolean" ;
    ds:optional "false"
  ] .

ds:global.subcomponent.button_icon a ds:Subcomponent ;
  ds:name "Button.Icon" ;
  ds:tier ds:global ;
  ds:parentComponent ds:global.component.button ;
  ds:standalone "false" .

ds:modifier_family.importance a ds:ModifierFamily ;
  ds:name "importance" .

ds:mod_importance_primary a ds:Modifier ;
  ds:name "primary" ;
  ds:modifierFamily ds:modifier_family.importance .

ds:react_button a ds:ImplementationObject ;
  ds:name "react button" ;
  ds:implementsBlock ds:global.component.button .
`;

/**
 * The annotated fixture's UNANNOTATED half: classes, properties, and
 * instances only. The mode matrix compiles this alongside ANNOTATED_TTL to
 * prove `mode: "auto"` really consults nothing — the annotated document
 * under auto must emit these exact bytes.
 */
export const ANNOTATED_BASE_TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

ex:Media a owl:Class ; rdfs:label "Media" .
ex:Book a owl:Class ; rdfs:subClassOf ex:Media ; rdfs:label "Book" ;
  skos:definition "A published volume." .
ex:Author a owl:Class ; rdfs:label "Author" .
ex:Secret a owl:Class ; rdfs:label "Secret" .
ex:Badge a owl:Class ; rdfs:label "Badge" .

ex:heading a owl:DatatypeProperty ; rdfs:domain ex:Media ; rdfs:range xsd:string .
ex:shortName a owl:DatatypeProperty ; rdfs:domain ex:Media ; rdfs:range xsd:string .
ex:note a owl:DatatypeProperty ; rdfs:domain ex:Media ; rdfs:range xsd:string .
ex:blurb a owl:DatatypeProperty ; rdfs:domain ex:Media ; rdfs:range xsd:string .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Media ; rdfs:range xsd:string .
ex:tag a owl:DatatypeProperty ; rdfs:domain ex:Media ; rdfs:range xsd:string .
ex:wrote a owl:ObjectProperty ; rdfs:domain ex:Author ; rdfs:range ex:Media .
ex:writtenBy a owl:ObjectProperty ; rdfs:domain ex:Media ; rdfs:range ex:Author .
ex:sealedIn a owl:ObjectProperty ; rdfs:domain ex:Media ; rdfs:range ex:Secret .
ex:badge a owl:ObjectProperty ; rdfs:domain ex:Media ; rdfs:range ex:Badge .

ex:b1 a ex:Book ;
  rdfs:label "B1 label" ;
  ex:heading "B1 heading" ;
  ex:shortName "B1 short" ;
  ex:note "B1 note" ;
  ex:blurb "B1 blurb" ;
  ex:title "The Title" ;
  ex:tag "alpha" , "beta" ;
  ex:writtenBy ex:a1 ;
  ex:sealedIn ex:s1 ;
  ex:badge ex:badge1 .
ex:a1 a ex:Author ; rdfs:label "Ada" .
ex:s1 a ex:Secret ; rdfs:label "S1" .
ex:badge1 a ex:Badge ; rdfs:label "Gold" .
`;

/**
 * Every v1 vocabulary term exercised once against MINIMAL-style classes —
 * the mode matrix's annotated input. Load-bearing annotations (they change
 * the annotated-mode emission): the Book rename, expose (three exposed, two
 * outside the allowlist), nonNull, the forced list cardinality on ex:tag,
 * the forced embeddable on ex:Badge (it has a NAMED instance — the
 * heuristic would say non-embeddable), the graphql-declared inverse pair,
 * and the four descriptive sources. Heuristic-coincident but exercised:
 * graphql:abstract on Media (already abstract by detection), graphql:prefix
 * "ex" (already registered), graphql:searchable (IR-only by design).
 */
export const ANNOTATED_TTL = `${ANNOTATED_BASE_TTL}
@prefix graphql: <${GRAPHQL}> .

<http://example.org/> graphql:prefix "ex" .

ex:Media graphql:abstract true ; graphql:expose true .
ex:Book graphql:name "Publication" ;
  graphql:expose true ;
  graphql:titleFrom ex:heading ;
  graphql:labelFrom ex:shortName ;
  graphql:commentFrom ex:note ;
  graphql:definitionFrom ex:blurb .
ex:Author graphql:expose true .
ex:Badge graphql:embeddable true .

ex:title graphql:nonNull true ; graphql:searchable true .
ex:tag graphql:singular false .
ex:wrote graphql:name "authored" ; graphql:inverse ex:writtenBy .
`;

/**
 * Slots: a ruled tree and an unruled class. `ex:Block` names the property
 * behind each slot with the class-to-property terms, and `ex:Part` inherits
 * them and adds its own parent rule. `ex:Note` carries no rule, so every slot
 * it fills comes from a standard-vocabulary default. `ex:Detail` is
 * embeddable: a value with no IRI still answers every slot.
 */
export const SLOTS_TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix graphql: <${GRAPHQL}> .

ex:Block a owl:Class ; rdfs:label "Block" ; skos:definition "A unit of interface." ;
  graphql:titleFrom ex:heading ;
  graphql:commentFrom ex:summary ;
  graphql:locationFrom ex:tier ;
  graphql:statusFrom ex:stage ;
  graphql:versionFrom ex:release .
ex:Part a owl:Class ; rdfs:subClassOf ex:Block ; rdfs:label "Part" ;
  graphql:parentFrom ex:partOf .
ex:Tier a owl:Class ; rdfs:label "Tier" .
ex:Note a owl:Class .
ex:Detail a owl:Class ; rdfs:label "Detail" ; graphql:embeddable true .

ex:heading a owl:DatatypeProperty, owl:FunctionalProperty ; rdfs:domain ex:Block ; rdfs:range xsd:string .
ex:summary a owl:DatatypeProperty, owl:FunctionalProperty ; rdfs:domain ex:Block ; rdfs:range xsd:string .
ex:stage a owl:DatatypeProperty, owl:FunctionalProperty ; rdfs:domain ex:Block ; rdfs:range xsd:string .
ex:release a owl:DatatypeProperty, owl:FunctionalProperty ; rdfs:domain ex:Block ; rdfs:range xsd:string .
ex:weight a owl:DatatypeProperty, owl:FunctionalProperty ; rdfs:domain ex:Block ; rdfs:range xsd:integer .
ex:alias a owl:DatatypeProperty ; rdfs:domain ex:Block ; rdfs:range xsd:string ; graphql:singular false .
ex:tier a owl:ObjectProperty, owl:FunctionalProperty ; rdfs:domain ex:Block ; rdfs:range ex:Tier .
ex:partOf a owl:ObjectProperty, owl:FunctionalProperty ; rdfs:domain ex:Part ; rdfs:range ex:Block .
ex:detail a owl:ObjectProperty, owl:FunctionalProperty ; rdfs:domain ex:Note ; rdfs:range ex:Detail .
ex:code a owl:DatatypeProperty, owl:FunctionalProperty ; rdfs:domain ex:Detail ; rdfs:range xsd:string .

ex:global a ex:Tier ; rdfs:label "Global" .

ex:button a ex:Block ;
  ex:heading "Button" ;
  ex:summary "Starts an action." , "Lance une action."@fr ;
  ex:tier ex:global ;
  ex:stage "stable" ;
  ex:release "1.2.0" ;
  ex:weight 3 ;
  ex:alias "btn" , "action" ;
  rdfs:comment "Ignored: the summary rule heads the chain." .

ex:icon a ex:Part ;
  ex:heading "Icon" ;
  ex:partOf ex:button ;
  skos:broader ex:global ;
  ex:stage "draft" .

ex:label a ex:Part ;
  ex:heading "Label" ;
  skos:broader ex:button .

ex:bare a ex:Block .

ex:first a ex:Note ;
  rdfs:label "First note" ;
  skos:definition "Defined, not commented." ;
  dcterms:isPartOf ex:button ;
  owl:versionInfo "2" ;
  ex:detail [ a ex:Detail ; ex:code "x = 1" ] .

ex:second a ex:Note ;
  dcterms:description "Described only." ;
  skos:broader ex:Block ;
  dcterms:isPartOf ex:first ;
  owl:versionInfo <http://www.w3.org/2002/07/owl#Class> .

ex:third a ex:Note ;
  dcterms:isPartOf ex:nowhere .

ex:fourth a ex:Note ;
  dcterms:isPartOf ex:button , "a literal wins" .

ex:loop a ex:Note ;
  skos:broader ex:loop ;
  dcterms:isPartOf ex:first .

ex:ping a ex:Note ; skos:broader ex:pong .
ex:pong a ex:Note ; skos:broader ex:ping .

ex:crowded a ex:Note ;
  skos:broader ex:gone-01 , ex:gone-02 , ex:gone-03 , ex:gone-04 , ex:gone-05 ,
    ex:gone-06 , ex:gone-07 , ex:gone-08 , ex:gone-09 , ex:gone-10 , ex:gone-11 ,
    ex:gone-12 , ex:gone-13 , ex:gone-14 , ex:gone-15 , ex:gone-16 , ex:zz-real ;
  dcterms:isPartOf ex:first .

ex:zz-real a ex:Note .

ex:fifth a ex:Note ;
  skos:broader [ rdfs:label "A blank node is no parent" ] ;
  dcterms:isPartOf ex:first .

# The design system's own shape: a subcomponent's parent is the component it
# belongs to. Some have none, some point at a thing that is not a node, and
# one names two parents, so the slot reads a single- and a multi-valued
# property the same way.
@prefix ds: <https://ds.canonical.com/> .

ds:Component a owl:Class ; rdfs:label "Component" ;
  graphql:locationFrom ds:tier ;
  graphql:statusFrom ds:documentationStage .
ds:Subcomponent a owl:Class ; rdfs:subClassOf ds:Component ; rdfs:label "Subcomponent" ;
  graphql:parentFrom ds:parentComponent .
ds:tier a owl:ObjectProperty ; rdfs:domain ds:Component ; rdfs:range ex:Tier .
ds:documentationStage a owl:DatatypeProperty , owl:FunctionalProperty ;
  rdfs:domain ds:Component ; rdfs:range xsd:string .
ds:parentComponent a owl:ObjectProperty ; rdfs:domain ds:Subcomponent ; rdfs:range ds:Component .

ds:card a ds:Component ; rdfs:label "Card" ; ds:tier ex:global ; ds:documentationStage "stable" .
ds:panel a ds:Component ; rdfs:label "Panel" .
ds:card-header a ds:Subcomponent ; rdfs:label "Card header" ; ds:parentComponent ds:card .
ds:orphan a ds:Subcomponent ; rdfs:label "Orphan" .
ds:astray a ds:Subcomponent ; rdfs:label "Astray" ; ds:parentComponent ds:not-a-component .
ds:shared a ds:Subcomponent ; rdfs:label "Shared" ;
  ds:parentComponent ds:panel , ds:card , ds:not-a-component .
`;

const DOCUMENTS_DEFINITIONS_TTL = `
@prefix ex: <http://example.org/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .
@prefix sh: <http://www.w3.org/ns/shacl#> .

ex:Doc a owl:Class .
ex:Author a owl:Class .
ex:title a owl:DatatypeProperty ; rdfs:domain ex:Doc ; rdfs:range xsd:string .
ex:name a owl:DatatypeProperty ; rdfs:domain ex:Author ; rdfs:range xsd:string .
ex:author a owl:ObjectProperty ; rdfs:domain ex:Doc ; rdfs:range ex:Author .

ex:DocShape a sh:NodeShape ; sh:targetClass ex:Doc ;
  sh:property [ sh:path ex:title ; sh:minCount 1 ; sh:datatype xsd:string ] .
`;

/**
 * Three documents, two of them with an author, under a shape that requires a
 * title. The graph conforms.
 */
export const DOCUMENTS_TTL = `${DOCUMENTS_DEFINITIONS_TTL}
ex:d1 a ex:Doc ; ex:title "One" ; ex:author ex:a1 .
ex:d2 a ex:Doc ; ex:title "Two" .
ex:d3 a ex:Doc ; ex:title "Three" ; ex:author ex:a2 .
ex:a1 a ex:Author ; ex:name "Ann" .
ex:a2 a ex:Author ; ex:name "Bob" .
`;

/** Two documents under the same shape, one without its title: it is refused. */
export const DOCUMENTS_NOT_CONFORMING_TTL = `${DOCUMENTS_DEFINITIONS_TTL}
ex:d1 a ex:Doc ; ex:title "One" .
ex:d2 a ex:Doc .
`;

/** Every document of `DOCUMENTS_TTL`, in one result. */
export const DOCUMENTS_QUERY = "{ docs { edges { node { uri title } } } }";

/**
 * The same documents, each with a deferred fragment. The documents are loaded
 * for the initial result, the two authors while the fragments are produced.
 */
export const DOCUMENTS_DEFERRED_QUERY = `{
  docs { edges { node {
    uri
    ... @defer(label: "rest") { title authors { edges { node { name } } } }
  } } }
}`;

/** How many entities `DOCUMENTS_DEFERRED_QUERY` loads for its initial result. */
export const DOCUMENTS_INITIAL_LOADS = 3;

/** A payload of a deferred fragment or of a streamed item. */
interface DeferredCasePayload {
  path: Array<string | number>;
  label?: string;
  data: Record<string, unknown> | null;
  errors?: Array<{ message: string; path: Array<string | number> }>;
}

/** An operation, and what Relay must get for it. */
interface DeferredCase {
  names: string;
  source: string;
  variableValues?: Record<string, unknown>;
  /**
   * The payloads after the initial one, without the locations of their errors
   * and without the mark of the last one.
   */
  later: DeferredCasePayload[];
  /** A failure that empties more when the fields are not deferred. */
  mergesOtherwise?: boolean;
  /** The field that failed before and is not given again. */
  withholds?: string;
}

/**
 * Operations with `@defer` and `@stream`, each with the payloads Relay must
 * get for it, over the schema of the test that reads them: an item whose
 * fields hold their own name and the item's id, and whose `bad`, `strict` and
 * `broken` fail.
 */
export const DEFERRED_CASES: DeferredCase[] = [
  {
    names: "a key that the query and the fragment both ask for",
    source: `
      { entry { __typename ... on Titled { __isTitled: __typename title } ...F @defer(label: "f") } }
      fragment F on Entry { ... on Titled { __isTitled: __typename } ... on Item { summary } }
    `,
    later: [
      {
        path: ["entry"],
        label: "f",
        data: {
          __typename: "Item",
          __isTitled: "Item",
          title: "title 1",
          summary: "summary 1",
        },
      },
    ],
  },
  {
    names: "a nested object that the query and the fragment share",
    source: `
      { item { tier { a } ...F @defer(label: "f") } }
      fragment F on Item { tier { a b } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { tier: { a: "a 1", b: "b 1" } },
      },
    ],
  },
  {
    names: "a list whose items the query and the fragment share",
    source: `
      { item { items { title } ...F @defer(label: "f") } }
      fragment F on Item { summary items { title summary tier { b } } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: {
          summary: "summary 1",
          items: [
            {
              title: "title 1.0",
              summary: "summary 1.0",
              tier: { b: "b 1.0" },
            },
            {
              title: "title 1.1",
              summary: "summary 1.1",
              tier: { b: "b 1.1" },
            },
          ],
        },
      },
    ],
  },
  {
    names: "a fragment on the root",
    source: `
      { item { title } ...F @defer(label: "f") }
      fragment F on Query { item { title summary } items(count: 1) { id } }
    `,
    later: [
      {
        path: [],
        label: "f",
        data: {
          item: { title: "title 1", summary: "summary 1" },
          items: [{ id: "0" }],
        },
      },
    ],
  },
  {
    names: "a deferred fragment inside another",
    source: `
      { item { title ...Outer @defer(label: "outer") } }
      fragment Outer on Item { title summary ...Inner @defer(label: "inner") }
      fragment Inner on Item { summary slow }
    `,
    later: [
      {
        path: ["item"],
        label: "outer",
        data: { title: "title 1", summary: "summary 1" },
      },
      {
        path: ["item"],
        label: "inner",
        data: { title: "title 1", summary: "summary 1", slow: "slow 1" },
      },
    ],
  },
  {
    names: "a fragment that adds nothing but the deferred one inside it",
    source: `
      { item { title ...Outer @defer(label: "outer") } }
      fragment Outer on Item { title ...Inner @defer(label: "inner") }
      fragment Inner on Item { summary }
    `,
    later: [
      {
        path: ["item"],
        label: "outer",
        data: { title: "title 1" },
      },
      {
        path: ["item"],
        label: "inner",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "two such fragments, one inside the other, on two objects",
    source: `
      { item { title tier { a } ...Outer @defer(label: "outer") } }
      fragment Outer on Item { title ...Middle @defer(label: "middle") }
      fragment Middle on Item { tier { a ...Inner @defer(label: "inner") } }
      fragment Inner on Tier { b }
    `,
    later: [
      {
        path: ["item"],
        label: "outer",
        data: { title: "title 1", tier: { a: "a 1" } },
      },
      {
        path: ["item"],
        label: "middle",
        data: { title: "title 1", tier: { a: "a 1" } },
      },
      {
        path: ["item", "tier"],
        label: "inner",
        data: { a: "a 1", b: "b 1" },
      },
    ],
  },
  {
    names: "such a fragment around the items of a list, once",
    source: `
      { item { items { id } ...Outer @defer(label: "outer") } }
      fragment Outer on Item { items { id ...Inner @defer(label: "inner") } }
      fragment Inner on Item { title }
    `,
    later: [
      {
        path: ["item"],
        label: "outer",
        data: { items: [{ id: "1.0" }, { id: "1.1" }] },
      },
      {
        path: ["item", "items", 0],
        label: "inner",
        data: { id: "1.0", title: "title 1.0" },
      },
      {
        path: ["item", "items", 1],
        label: "inner",
        data: { id: "1.1", title: "title 1.1" },
      },
    ],
  },
  {
    names: "such a fragment on each item of a list",
    source: `
      { items(count: 2) { id ...Outer @defer(label: "outer") } }
      fragment Outer on Item { id ...Inner @defer(label: "inner") }
      fragment Inner on Item { summary }
    `,
    later: [
      { path: ["items", 0], label: "outer", data: { id: "0" } },
      { path: ["items", 1], label: "outer", data: { id: "1" } },
      {
        path: ["items", 0],
        label: "inner",
        data: { id: "0", summary: "summary 0" },
      },
      {
        path: ["items", 1],
        label: "inner",
        data: { id: "1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "a fragment that adds nothing and holds no deferred one, at once",
    source: `
      { item { title ...F @defer(label: "f") ...G @defer(label: "g") } }
      fragment F on Item { title }
      fragment G on Item { summary }
    `,
    later: [
      { path: ["item"], label: "f", data: { title: "title 1" } },
      {
        path: ["item"],
        label: "g",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "such a fragment reached through two others, once",
    source: `
      { item { title ...F @defer(label: "f") ...G @defer(label: "g") ...H @defer(label: "h") } }
      fragment F on Item { ...Shared }
      fragment G on Item { ...Shared }
      fragment Shared on Item { ... @defer(label: "inner") { title } }
      fragment H on Item { summary }
    `,
    later: [
      { path: ["item"], label: "f", data: { title: "title 1" } },
      { path: ["item"], label: "inner", data: { title: "title 1" } },
      { path: ["item"], label: "g", data: { title: "title 1" } },
      {
        path: ["item"],
        label: "h",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "such a fragment without a label",
    source: `
      { item { title ... @defer { title } ...G @defer(label: "g") } }
      fragment G on Item { summary }
    `,
    later: [
      { path: ["item"], data: { title: "title 1" } },
      {
        path: ["item"],
        label: "g",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "a fragment that adds nothing to the deferred one around it",
    source: `
      { item { title ...Outer @defer(label: "outer") } }
      fragment Outer on Item { summary ...Inner @defer(label: "inner") }
      fragment Inner on Item { title summary }
    `,
    later: [
      {
        path: ["item"],
        label: "outer",
        data: { title: "title 1", summary: "summary 1" },
      },
      {
        path: ["item"],
        label: "inner",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    // graphql announces C only when B is delivered. That the deferred fragment
    // inside Shared is delivered before says nothing of C.
    names: "a fragment around one that was delivered before, once and whole",
    source: `
      { item { title ...Shared ...B @defer(label: "b") } }
      fragment Shared on Item { id ...Inner @defer(label: "inner") }
      fragment Inner on Item { tier { a } }
      fragment B on Item { summary ...C @defer(label: "c") }
      fragment C on Item { ... on Titled { __isTitled: __typename } slow ...Shared }
    `,
    later: [
      {
        path: ["item"],
        label: "inner",
        data: { title: "title 1", id: "1", tier: { a: "a 1" } },
      },
      {
        path: ["item"],
        label: "b",
        data: {
          title: "title 1",
          id: "1",
          tier: { a: "a 1" },
          summary: "summary 1",
        },
      },
      {
        path: ["item"],
        label: "c",
        data: {
          title: "title 1",
          id: "1",
          tier: { a: "a 1" },
          summary: "summary 1",
          __isTitled: "Item",
          slow: "slow 1",
        },
      },
    ],
  },
  {
    names: "three fragments, each inside the one before",
    source: `
      { item { id ...A @defer(label: "a") } }
      fragment A on Item { title ...B @defer(label: "b") }
      fragment B on Item { summary ...C @defer(label: "c") }
      fragment C on Item { slow }
    `,
    later: [
      { path: ["item"], label: "a", data: { id: "1", title: "title 1" } },
      {
        path: ["item"],
        label: "b",
        data: { id: "1", title: "title 1", summary: "summary 1" },
      },
      {
        path: ["item"],
        label: "c",
        data: {
          id: "1",
          title: "title 1",
          summary: "summary 1",
          slow: "slow 1",
        },
      },
    ],
  },
  {
    names: "a fragment on a field that the query asks for twice",
    source: `
      { item { ...A @defer(label: "a") } item { title } }
      fragment A on Item { title ...B @defer(label: "b") }
      fragment B on Item { summary }
    `,
    later: [
      { path: ["item"], label: "a", data: { title: "title 1" } },
      {
        path: ["item"],
        label: "b",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "a fragment that adds nothing to a streamed item",
    source: `
      { items(count: 2) @stream(initialCount: 1, label: "s") { id ...F @defer(label: "f") } }
      fragment F on Item { id }
    `,
    later: [
      { path: ["items", 0], label: "f", data: { id: "0" } },
      { path: ["items", 1], label: "s", data: { id: "1" } },
      { path: ["items", 1], label: "f", data: { id: "1" } },
    ],
  },
  {
    names: "such a fragment on the items of a stream inside another",
    source: `
      { item { id ...F @defer(label: "f") } }
      fragment F on Item { items @stream(initialCount: 1, label: "s") { id ...G @defer(label: "g") } }
      fragment G on Item { id }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { id: "1", items: [{ id: "1.0" }] },
      },
      { path: ["item", "items", 0], label: "g", data: { id: "1.0" } },
      { path: ["item", "items", 1], label: "s", data: { id: "1.1" } },
      { path: ["item", "items", 1], label: "g", data: { id: "1.1" } },
    ],
  },
  {
    names: "such a fragment around one that fails",
    source: `
      { item { title ...Outer @defer(label: "outer") } }
      fragment Outer on Item { title ...Inner @defer(label: "inner") }
      fragment Inner on Item { strict }
    `,
    later: [
      { path: ["item"], label: "outer", data: { title: "title 1" } },
      {
        path: ["item"],
        label: "inner",
        data: null,
        errors: [{ message: "no strict", path: ["item", "strict"] }],
      },
    ],
    mergesOtherwise: true,
  },
  {
    names: "a fragment on a streamed item, with a nested object",
    source: `
      { items(count: 2) @stream(initialCount: 1, label: "s") { title tier { a } ...F @defer(label: "f") } }
      fragment F on Item { title tier { a b } }
    `,
    later: [
      {
        path: ["items", 1],
        label: "s",
        data: { title: "title 1", tier: { a: "a 1" } },
      },
      {
        path: ["items", 0],
        label: "f",
        data: { title: "title 0", tier: { a: "a 0", b: "b 0" } },
      },
      {
        path: ["items", 1],
        label: "f",
        data: { title: "title 1", tier: { a: "a 1", b: "b 1" } },
      },
    ],
  },
  {
    names: "a stream inside a deferred fragment, counted from its own items",
    source: `
      { item { title ...F @defer(label: "f") } }
      fragment F on Item { items @stream(initialCount: 1, label: "s") { title } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", items: [{ title: "title 1.0" }] },
      },
      { path: ["item", "items", 1], label: "s", data: { title: "title 1.1" } },
    ],
  },
  {
    names: "two fragments that share a field, each with its own label",
    source: `
      { item { title ...F @defer(label: "f") ...G @defer(label: "g") } }
      fragment F on Item { summary }
      fragment G on Item { summary tier { a } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", summary: "summary 1", tier: { a: "a 1" } },
      },
      {
        path: ["item"],
        label: "g",
        data: { title: "title 1", summary: "summary 1", tier: { a: "a 1" } },
      },
    ],
  },
  {
    names: "two fragments that ask for the same fields",
    source: `
      { item { title ...F @defer(label: "f") ...G @defer(label: "g") } }
      fragment F on Item { summary }
      fragment G on Item { summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", summary: "summary 1" },
      },
      {
        path: ["item"],
        label: "g",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
  {
    names: "a field asked for under several aliases",
    source: `
      { item { one: title nest: tier { a } ...F @defer(label: "f") } }
      fragment F on Item { one: title two: title nest: tier { a z: b } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: {
          one: "title 1",
          two: "title 1",
          nest: { a: "a 1", z: "b 1" },
        },
      },
    ],
  },
  {
    names: "a field asked for under the alias __proto__",
    source: `
      { item { title ...F @defer(label: "f") } }
      fragment F on Item { __proto__: summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: JSON.parse(`{ "title": "title 1", "__proto__": "summary 1" }`),
      },
    ],
  },
  {
    names: "a fragment that fails",
    source: `
      { item { title ...F @defer(label: "f") } }
      fragment F on Item { summary strict }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: null,
        errors: [{ message: "no strict", path: ["item", "strict"] }],
      },
    ],
    mergesOtherwise: true,
  },
  {
    names: "two fragments that share a field that fails, its error in each",
    source: `
      { item { title ...F @defer(label: "f") ...G @defer(label: "g") } }
      fragment F on Item { strict }
      fragment G on Item { summary strict }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: null,
        errors: [{ message: "no strict", path: ["item", "strict"] }],
      },
      {
        path: ["item"],
        label: "g",
        data: null,
        errors: [{ message: "no strict", path: ["item", "strict"] }],
      },
    ],
    mergesOtherwise: true,
  },
  {
    names:
      "two fragments that share a field that fails and can be null, its error in one",
    source: `
      { item { title ...F @defer(label: "f") ...G @defer(label: "g") } }
      fragment F on Item { bad }
      fragment G on Item { bad }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", bad: null },
        errors: [{ message: "no bad", path: ["item", "bad"] }],
      },
      { path: ["item"], label: "g", data: { title: "title 1" } },
    ],
    withholds: "bad",
  },
  {
    names: "a fragment with a field that fails and can be null",
    source: `
      { item { title ...F @defer(label: "f") } }
      fragment F on Item { bad summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", bad: null, summary: "summary 1" },
        errors: [{ message: "no bad", path: ["item", "bad"] }],
      },
    ],
  },
  {
    names: "every error of a fragment that graphql gives in several entries",
    source: `
      { item { title tier { a } ...F @defer(label: "f") } }
      fragment F on Item { bad tier { broken } }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", tier: { a: "a 1", broken: null }, bad: null },
        errors: [
          { message: "no broken", path: ["item", "tier", "broken"] },
          { message: "no bad", path: ["item", "bad"] },
        ],
      },
    ],
  },
  {
    names: "a field that failed in one fragment, which the next leaves out",
    source: `
      { item { title ...F @defer(label: "f") } }
      fragment F on Item { bad ...G @defer(label: "g") }
      fragment G on Item { bad summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", bad: null },
        errors: [{ message: "no bad", path: ["item", "bad"] }],
      },
      {
        path: ["item"],
        label: "g",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
    withholds: "bad",
  },
  {
    names: "a field that failed in the query, which the fragment leaves out",
    source: `
      { item { title bad ...F @defer(label: "f") } }
      fragment F on Item { bad summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
    withholds: "bad",
  },
  {
    names: "an object that a failure inside it emptied, left out as well",
    source: `
      { item { title tier { a strict } ...F @defer(label: "f") } }
      fragment F on Item { tier { a } summary }
    `,
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
    withholds: "tier",
  },
  {
    names: "a field that failed in the items of a list",
    source: `
      { items(count: 2) { title bad } ...F @defer(label: "f") }
      fragment F on Query { items(count: 2) { bad summary } }
    `,
    later: [
      {
        path: [],
        label: "f",
        data: {
          items: [
            { title: "title 0", summary: "summary 0" },
            { title: "title 1", summary: "summary 1" },
          ],
        },
      },
    ],
    withholds: "bad",
  },
  {
    names: "a field that failed in a streamed item",
    source: `
      { items(count: 1) @stream(label: "s") { title bad ...F @defer(label: "f") } }
      fragment F on Item { bad summary }
    `,
    later: [
      {
        path: ["items", 0],
        label: "s",
        data: { title: "title 0", bad: null },
        errors: [{ message: "no bad", path: ["items", 0, "bad"] }],
      },
      {
        path: ["items", 0],
        label: "f",
        data: { title: "title 0", summary: "summary 0" },
      },
    ],
    withholds: "bad",
  },
  {
    names: "a fragment whose condition holds",
    source: `
      query ($on: Boolean!) { item { title ...F @defer(if: $on, label: "f") } }
      fragment F on Item { summary }
    `,
    variableValues: { on: true },
    later: [
      {
        path: ["item"],
        label: "f",
        data: { title: "title 1", summary: "summary 1" },
      },
    ],
  },
];
