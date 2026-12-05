import { RDF, XSD } from "./constants.js";

/**
 * Each XSD datatype's base type (XML Schema 1.1 Part 2, the built-in
 * derivation tree), and rdf:langString under xsd:string: an RDF 1.1 plain
 * literal with a language tag is still text, and a label typed xsd:string by
 * its ontology is routinely given tagged values.
 */
const BASE: Record<string, string> = {
  integer: "decimal",
  nonPositiveInteger: "integer",
  negativeInteger: "nonPositiveInteger",
  long: "integer",
  int: "long",
  short: "int",
  byte: "short",
  nonNegativeInteger: "integer",
  positiveInteger: "nonNegativeInteger",
  unsignedLong: "nonNegativeInteger",
  unsignedInt: "unsignedLong",
  unsignedShort: "unsignedInt",
  unsignedByte: "unsignedShort",
  normalizedString: "string",
  token: "normalizedString",
  language: "token",
  NMTOKEN: "token",
  Name: "token",
  NCName: "Name",
  ID: "NCName",
  IDREF: "NCName",
  ENTITY: "NCName",
  dateTimeStamp: "dateTime",
  dayTimeDuration: "duration",
  yearMonthDuration: "duration",
};

/** The datatype and its bases up the derivation tree, nearest first. */
const ancestry = (datatype: string): string[] => {
  const chain = [datatype];
  if (datatype === `${RDF}langString`) return [...chain, `${XSD}string`];
  for (
    let local = datatype.startsWith(XSD) ? datatype.slice(XSD.length) : "";
    BASE[local];
    local = BASE[local] as string
  ) {
    chain.push(`${XSD}${BASE[local]}`);
  }
  return chain;
};

/**
 * Whether a shape's `sh:datatype` can hold together with a range: equal to
 * it, derived from it (the shape narrows the range: `xsd:nonNegativeInteger`
 * on `xsd:integer`), or a base of it (the shape is weaker than the range:
 * `xsd:integer` on `xsd:int`, which is also how the store keeps every
 * derived integer, since it rewrites them to `xsd:integer`). Anything else
 * is a contradiction: no literal can satisfy both (`xsd:string` on
 * `xsd:anyURI`). The rule that decides whether a shape pins a field's kind
 * reads the same derivation.
 */
export default function isDatatypeWithin(
  datatype: string,
  range: string,
): boolean {
  return (
    ancestry(datatype).includes(range) || ancestry(range).includes(datatype)
  );
}
