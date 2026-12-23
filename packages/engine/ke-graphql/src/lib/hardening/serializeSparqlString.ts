/** The escape of each character a double-quoted string cannot hold as is. */
const ESCAPES: Readonly<Record<string, string>> = {
  "\\": "\\\\",
  '"': '\\"',
  "\n": "\\n",
  "\r": "\\r",
};

/**
 * Serialize a string as a SPARQL string literal, so a value a client chose
 * can sit in a query as data and never as syntax: the value between double
 * quotes, with each backslash, double quote, line feed and carriage return
 * written as its escape (`\\`, `\"`, `\n`, `\r`), the only characters the
 * grammar's double-quoted string (STRING_LITERAL2) does not take as they are.
 * Every other character, `\u` sequences of the value included, stays as it
 * is, and the literal reads back as exactly the value. Pure.
 */
export default function serializeSparqlString(value: string): string {
  return `"${value.replace(/[\\"\n\r]/g, (char) => ESCAPES[char] as string)}"`;
}
