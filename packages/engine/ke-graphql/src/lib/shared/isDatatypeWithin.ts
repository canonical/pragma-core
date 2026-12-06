import { XSD } from "./constants.js";

/**
 * Each XSD datatype's base type (XML Schema 1.1 Part 2, the built-in
 * derivation tree).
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

/**
 * The datatype and its bases, nearest first: a custom datatype's
 * `owl:onDatatype` base, transitively (a cycle stops the walk), then the
 * XSD derivation tree.
 */
const ancestry = (
  datatype: string,
  custom: ReadonlyMap<string, string>,
): string[] => {
  const chain: string[] = [];
  for (
    let current: string | undefined = datatype;
    current !== undefined && !chain.includes(current);
    current =
      custom.get(current) ??
      (current.startsWith(XSD) && BASE[current.slice(XSD.length)]
        ? `${XSD}${BASE[current.slice(XSD.length)]}`
        : undefined)
  ) {
    chain.push(current);
  }
  return chain;
};

/**
 * Whether a shape's `sh:datatype` can hold together with a range: equal to
 * it, derived from it (the shape narrows the range: `xsd:nonNegativeInteger`
 * on `xsd:integer`, or a custom datatype restricting the range), or a base
 * of it (the shape is weaker than the range: `xsd:integer` on `xsd:int`,
 * which is also how the store keeps every derived integer, since it
 * rewrites them to `xsd:integer`). `custom` maps each custom datatype to
 * its `owl:onDatatype` base. Anything else is a contradiction: no literal
 * satisfies both (`xsd:string` on `xsd:anyURI`; `rdf:langString` on
 * `xsd:string`, since a tagged literal is not an `xsd:string`). The rule
 * that decides whether a shape pins a field's kind reads the same
 * derivation.
 */
export default function isDatatypeWithin(
  datatype: string,
  range: string,
  custom: ReadonlyMap<string, string> = new Map(),
): boolean {
  return (
    ancestry(datatype, custom).includes(range) ||
    ancestry(range, custom).includes(datatype)
  );
}
