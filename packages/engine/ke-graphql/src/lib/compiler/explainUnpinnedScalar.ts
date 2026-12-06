import {
  type CustomDatatypes,
  isDatatypeDerivedFrom,
  XSD,
} from "../shared/index.js";

/**
 * The datatypes whose every value each scalar reads without a coercion
 * that can fail or lose precision. `Int` is 32 bits: `xsd:integer` and
 * `xsd:long` are not. `Float` is a double: `xsd:double` and `xsd:float`
 * admit NaN and INF, an `xsd:decimal` or `xsd:integer` has no bound, and an
 * `xsd:long` above 2^53 reads inexactly, so only the integers a double
 * holds exactly qualify. `String` reads any literal.
 */
const BASES: Record<string, readonly string[]> = {
  Boolean: [`${XSD}boolean`],
  Int: [`${XSD}int`, `${XSD}unsignedShort`],
  Float: [`${XSD}int`, `${XSD}unsignedInt`],
};

const ADVICE: Record<string, string> = {
  String: "add sh:datatype (any datatype: every literal reads as a String)",
  Boolean: "add sh:datatype xsd:boolean",
  Int: "add sh:datatype xsd:int or a narrower type: GraphQL Int holds 32 bits, xsd:integer and xsd:long do not",
  Float:
    "add sh:datatype xsd:int, xsd:unsignedInt or a narrower integer type: xsd:double and xsd:float admit NaN and INF, an unbounded xsd:decimal can overflow, and an xsd:long above 2^53 reads inexactly, none of which a GraphQL Float carries as stated",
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
