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

/** What a datatype stands for: the members of a union datatype, transitively, else itself. */
const membersOf = (
  datatype: string,
  unions: ReadonlyMap<string, readonly string[]>,
  seen: readonly string[] = [],
): string[] => {
  const members = unions.get(datatype);
  if (!members || seen.includes(datatype)) return [datatype];
  return members.flatMap((member) =>
    membersOf(member, unions, [...seen, datatype]),
  );
};

/** The custom datatypes of an ontology, as `isDatatypeWithin` reads them. */
export interface CustomDatatypes {
  /** Each restriction's `owl:onDatatype` base. */
  bases: ReadonlyMap<string, string>;
  /** Each union datatype's `owl:unionOf` members. */
  unions: ReadonlyMap<string, readonly string[]>;
}

/**
 * Whether a shape's `sh:datatype` can hold together with a range: some
 * value can satisfy both. Each side stands for its members when it is a
 * union datatype; two datatypes hold together when one is the other, is
 * derived from it (the shape narrows the range: `xsd:nonNegativeInteger`
 * on `xsd:integer`, or a restriction of the range) or is a base of it (the
 * shape is weaker: `xsd:integer` on `xsd:int`, which is also how the store
 * keeps every derived integer). Anything else is a contradiction
 * (`xsd:string` on `xsd:anyURI`; `rdf:langString` against `xsd:string`,
 * since a tagged literal is not an `xsd:string`). The rule that decides
 * whether a shape pins a field's kind reads the same derivation.
 */
export default function isDatatypeWithin(
  datatype: string,
  range: string,
  custom: CustomDatatypes = { bases: new Map(), unions: new Map() },
): boolean {
  const ranges = membersOf(range, custom.unions);
  return membersOf(datatype, custom.unions).some((member) =>
    ranges.some(
      (other) =>
        ancestry(member, custom.bases).includes(other) ||
        ancestry(other, custom.bases).includes(member),
    ),
  );
}

/**
 * Whether every value of a datatype is a value of one of the bases: the
 * datatype, or each member of a union datatype, is a base or is derived
 * from one (through `owl:onDatatype`, then the XSD derivation tree). This
 * is the derivation `isDatatypeWithin` reads, asked in one direction only:
 * `xsd:short` is within `xsd:int`, `xsd:integer` is not.
 */
export const isDatatypeDerivedFrom = (
  datatype: string,
  bases: readonly string[],
  custom: CustomDatatypes = { bases: new Map(), unions: new Map() },
): boolean =>
  membersOf(datatype, custom.unions).every((member) =>
    ancestry(member, custom.bases).some((type) => bases.includes(type)),
  );
