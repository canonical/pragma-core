import {
  type CustomDatatypes,
  isDatatypeDerivedFrom,
  XSD,
} from "../shared/index.js";

/**
 * The datatypes whose every value each scalar reads without a coercion
 * that can fail. `Int` is 32 bits: `xsd:integer` and `xsd:long` are not.
 * `Float` is a finite double: `xsd:double` and `xsd:float` admit NaN and
 * INF, and an `xsd:decimal` or `xsd:integer` has no bound, so only the
 * bounded integers qualify. `String` reads any literal.
 */
const BASES: Record<string, readonly string[]> = {
  Boolean: [`${XSD}boolean`],
  Int: [`${XSD}int`, `${XSD}unsignedShort`],
  Float: [`${XSD}long`, `${XSD}unsignedLong`],
};

const ADVICE: Record<string, string> = {
  String: "add sh:datatype (any datatype: every literal reads as a String)",
  Boolean: "add sh:datatype xsd:boolean",
  Int: "add sh:datatype xsd:int or a narrower type: GraphQL Int holds 32 bits, xsd:integer and xsd:long do not",
  Float:
    "add sh:datatype xsd:long or a narrower integer type: xsd:double and xsd:float admit NaN and INF and an unbounded xsd:decimal can overflow, which GraphQL Float cannot carry",
};

/**
 * Why a shape's `sh:datatype` does not pin the values of a field of scalar
 * `scalar` to ones it always answers, or undefined when it does. The
 * datatype is read through the XSD derivation tree and `owl:onDatatype`,
 * never by its own scalar. Pure.
 */
export default function explainUnpinnedScalar(
  scalar: string,
  datatype: string | undefined,
  custom: CustomDatatypes,
): string | undefined {
  const bases = BASES[scalar];
  const pinned =
    datatype !== undefined &&
    (bases === undefined || isDatatypeDerivedFrom(datatype, bases, custom));
  return pinned ? undefined : (ADVICE[scalar] ?? ADVICE.String);
}
