import type {
  PrefixMap,
  ResultDescription,
  ShaclPath,
  Term,
  ValidationResult,
} from "../types.js";
import { SH } from "./constants.js";

const OPERATORS = { zeroOrMore: "*", oneOrMore: "+", zeroOrOne: "?" } as const;

/** What a result of each core component says, given the thing, the property and the value. */
const SENTENCES: Record<
  string,
  (thing: string, property: string, value: string) => string
> = {
  MinCountConstraintComponent: (t, p) => `${t} has too few values for ${p}.`,
  MaxCountConstraintComponent: (t, p) => `${t} has too many values for ${p}.`,
  DatatypeConstraintComponent: (t, p, v) =>
    `${t} has a value of the wrong datatype for ${p}: ${v}.`,
  ClassConstraintComponent: (t, p, v) =>
    `${t} has a value for ${p} that is not of the required class: ${v}.`,
  NodeKindConstraintComponent: (t, p, v) =>
    `${t} has a value of the wrong kind for ${p}: ${v}.`,
  PatternConstraintComponent: (t, p, v) =>
    `${t} has a value for ${p} that does not match the pattern: ${v}.`,
  MinLengthConstraintComponent: (t, p, v) =>
    `${t} has a value for ${p} that is too short: ${v}.`,
  MaxLengthConstraintComponent: (t, p, v) =>
    `${t} has a value for ${p} that is too long: ${v}.`,
  InConstraintComponent: (t, p, v) =>
    `${t} has a value for ${p} that is not one of the allowed values: ${v}.`,
  HasValueConstraintComponent: (t, p) =>
    `${t} lacks the required value for ${p}.`,
  UniqueLangConstraintComponent: (t, p) =>
    `${t} has more than one value in one language for ${p}.`,
  ClosedConstraintComponent: (t, p) =>
    `${t} has a property its shape does not allow: ${p}.`,
};

/** The prefixed name of an IRI under the longest matching namespace, else the IRI in brackets. */
function compact(iri: string, prefixes: PrefixMap): string {
  let best: [string, string] | undefined;
  for (const [prefix, namespace] of Object.entries(prefixes)) {
    if (
      iri.startsWith(namespace) &&
      iri.length > namespace.length &&
      namespace.length > (best?.[1].length ?? 0)
    ) {
      best = [prefix, namespace];
    }
  }
  return best ? `${best[0]}:${iri.slice(best[1].length)}` : `<${iri}>`;
}

/** A SHACL path in SPARQL syntax, with prefixed names. */
function formatPath(path: ShaclPath, prefixes: PrefixMap): string {
  switch (path.kind) {
    case "predicate":
      return compact(path.iri, prefixes);
    case "inverse":
      return `^${formatPath(path.path, prefixes)}`;
    case "sequence":
      return `(${path.paths.map((p) => formatPath(p, prefixes)).join("/")})`;
    case "alternative":
      return `(${path.paths.map((p) => formatPath(p, prefixes)).join("|")})`;
    default:
      return `${formatPath(path.path, prefixes)}${OPERATORS[path.kind]}`;
  }
}

/** A term as a reader sees it: a prefixed name, a quoted literal, or "a blank node". */
function formatValue(term: Term, prefixes: PrefixMap): string {
  if (term.termType === "NamedNode") return compact(term.value, prefixes);
  if (term.termType === "BlankNode") return "a blank node";
  return JSON.stringify(term.value);
}

/** The message in the language asked for, else an untagged one, else the first. */
function pickMessage(
  messages: readonly Term[],
  lang: string,
): string | undefined {
  return (
    messages.find(
      (message) => message.termType === "Literal" && message.language === lang,
    ) ??
    messages.find(
      (message) => message.termType === "Literal" && !message.language,
    ) ??
    messages.at(0)
  )?.value;
}

/**
 * Put a validation result into words: the thing it is about, the property,
 * and a message. The shape's own `sh:message` wins (in `lang`, else
 * untagged, else the first); otherwise the message is a sentence for the
 * constraint component that names the thing and the property.
 *
 * @example
 * ```ts
 * describeValidationResult(result, { prefixes: { ds: "https://ds.canonical.com/" } });
 * // → { thing: "ds:button", property: "ds:tier",
 * //     message: "ds:button has too few values for ds:tier." }
 * ```
 */
export default function describeValidationResult(
  result: ValidationResult,
  options: { prefixes?: PrefixMap; lang?: string } = {},
): ResultDescription {
  const prefixes = options.prefixes ?? {};
  const thing = formatValue(result.focus, prefixes);
  const property = result.path ? formatPath(result.path, prefixes) : undefined;
  const component = result.component.startsWith(SH)
    ? result.component.slice(SH.length)
    : result.component;
  const value = result.value ? formatValue(result.value, prefixes) : "none";
  const sentence =
    SENTENCES[component]?.(thing, property ?? "the node itself", value) ??
    `${thing} fails ${component.replace(/ConstraintComponent$/, "")}${property ? ` on ${property}` : ""}.`;
  return {
    thing,
    ...(property ? { property } : {}),
    message: pickMessage(result.messages, options.lang ?? "en") ?? sentence,
  };
}
