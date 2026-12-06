/**
 * Serialize an entity's neighbourhood as Turtle — the dense form of the read.
 *
 * The JSON projection is faithful but expensive: one named node costs about 95
 * bytes of wrapper to convey thirteen characters, and that overhead is paid per
 * term. Measured on one button, structure alone was ~6.1 KB of a 15.8 KB read.
 * Turtle spends the prefixes ONCE and then writes each term as itself.
 *
 * It is not merely shorter — it is the shape this data already has:
 *
 * - IRI versus literal is SYNTAX (`ds:Foo` against `"Foo"`), which is the whole
 *   thing the typed-term projection had to carry a `termType` field to say.
 * - A blank node is `[ … ]` inline, which is exactly the record the reader
 *   assembles by hand for the JSON form.
 * - Datatypes and language tags are native (`"x"@en`, `"2026-02-20"^^xsd:date`).
 * - An inbound edge is just a triple written the other way round. The whole
 *   `InboundGroup` structure exists only because JSON cannot point an arrow
 *   backwards.
 *
 * Counts, samples and truncations ride as `#` comments. That is not a fallback:
 * a comment is the one place a serialization can say something ABOUT the data
 * without asserting it as data, and a reader — human or model — takes it the
 * same way.
 *
 * Pure: it reads only the projection it is handed, so the same neighbourhood
 * always renders the same bytes.
 */

import type {
  InboundGroup,
  InspectResult,
  NestedRecord,
  PredicateGroup,
  ReadTerm,
} from "../runtime/readEntity.js";
import writeTurtleName from "./writeTurtleName.js";

/** A prefix map: prefix label to namespace IRI. */
type Prefixes = Readonly<Record<string, string>>;

/** Writes the names of one document and collects the prefixes they use. */
interface Namer {
  /** Write an absolute IRI as a Turtle name. */
  readonly writeIri: (iri: string) => string;
  /**
   * Write a compacted name from the payload (a datatype or a nested key) as a
   * Turtle name, through the IRI the reader recorded for it.
   */
  readonly writeKey: (key: string) => string;
  /** The prefix labels the written names use, for the `@prefix` header. */
  readonly used: ReadonlySet<string>;
}

const RDF_TYPE = "http://www.w3.org/1999/02/22-rdf-syntax-ns#type";

/** Characters that must be escaped inside a single-line Turtle literal. */
const ESCAPES: Readonly<Record<string, string>> = {
  "\\": "\\\\",
  '"': '\\"',
  "\n": "\\n",
  "\r": "\\r",
  "\t": "\\t",
};

/** Whether a literal is better served by a triple-quoted long string. */
function isMultiline(value: string): boolean {
  return value.includes("\n");
}

/** Escape a literal for the single-line `"…"` form. */
function escapeShort(value: string): string {
  return value.replace(/[\\"\n\r\t]/g, (char) => ESCAPES[char] ?? char);
}

/**
 * Escape a literal for the `"""…"""` form.
 *
 * Only backslashes and a trailing/tripled quote need attention there — newlines
 * are the entire point of the form and must survive untouched, which is what
 * keeps an embedded YAML or Markdown body readable rather than turning it into
 * one `\n`-riddled line.
 */
function escapeLong(value: string): string {
  return (
    value
      .replace(/\\/g, "\\\\")
      .replace(/"""/g, '\\"\\"\\"')
      // A value ENDING in a quote would run straight into the closing delimiter
      // and produce four quotes, which no parser reads as intended. Truncation
      // makes this reachable on ordinary prose, not just on hostile input.
      .replace(/"$/, '\\"')
  );
}

/**
 * Create the {@link Namer} for one document.
 *
 * A compacted name is not Turtle (its local part is unescaped) and cannot be
 * read back by parsing: `urn:isbn:1` may be an absolute IRI or `isbn:1` under a
 * prefix named `urn`. So a key is written through the IRI the reader recorded
 * for it in `iris`; a key the reader recorded nothing for is the IRI itself.
 */
function createNamer(
  prefixes: Prefixes,
  iris: Readonly<Record<string, string>>,
): Namer {
  const used = new Set<string>();
  const writeIri = (iri: string): string => {
    const { name, prefix } = writeTurtleName(iri, prefixes);
    if (prefix !== undefined) used.add(prefix);
    return name;
  };
  return { writeIri, writeKey: (key) => writeIri(iris[key] ?? key), used };
}

/** Render one term in Turtle: a prefixed name, an `<iri>`, or a literal. */
function renderTerm(term: ReadTerm, namer: Namer): string {
  if (term.termType === "NamedNode") return namer.writeIri(term.value);
  if (term.termType === "BlankNode") {
    // A bare `[]` — the label is store-local and re-minted on every load, so
    // writing it would publish an identifier that means nothing on the next read.
    return "[]";
  }
  const body = isMultiline(term.value)
    ? `"""${escapeLong(term.value)}"""`
    : `"${escapeShort(term.value)}"`;
  // Direction is RDF 1.2's `@lang--dir`; it only ever accompanies a language.
  if (term.language) {
    return `${body}@${term.language}${term.direction ? `--${term.direction}` : ""}`;
  }
  if (term.datatype) return `${body}^^${namer.writeKey(term.datatype)}`;
  return body;
}

/**
 * `# ds:guidelines — 5,814 chars, showing 400` — states a preview as a preview.
 *
 * On its OWN line ABOVE the triple, never trailing it: a Turtle comment runs to
 * end of line, so a note placed after the object swallows the `;` or `.` that
 * terminates the statement and silently breaks the document.
 */
function truncationNote(predicate: string, term: ReadTerm): string | undefined {
  if (!term.truncated || term.length === undefined) return undefined;
  const total = term.length.toLocaleString("en-US");
  return `  # ${predicate} — ${total} chars, showing ${term.value.length}`;
}

/** `# ds:hasTokenBinding — 24 objects, showing 10` — a cut group, stated as one. */
function cutNote(group: PredicateGroup, namer: Namer): string | undefined {
  if (!group.truncated || group.count === undefined) return undefined;
  const total = group.count.toLocaleString("en-US");
  return `  # ${renderTerm(group.predicate, namer)} — ${total} objects, showing ${group.objects.length}`;
}

/** Render one inlined blank node as a Turtle `[ … ]` record. */
function renderNested(record: NestedRecord, namer: Namer): string {
  const fields = Object.entries(record).map(([field, value]) => {
    // `type` was hoisted out of the record body on the way in; `a` is Turtle's
    // own shorthand for it, so it goes back exactly where it came from.
    const predicate = field === "type" ? "a" : namer.writeKey(field);
    return `${predicate} ${renderTerm(value, namer)}`;
  });
  return `[ ${fields.join(" ; ")} ]`;
}

/** `@prefix` lines for the labels a document uses, so it declares no more. */
function declarePrefixes(
  used: ReadonlySet<string>,
  prefixes: Prefixes,
): string[] {
  return [...used]
    .sort((a, b) => a.localeCompare(b))
    .map((prefix) => `@prefix ${prefix}: <${prefixes[prefix]}> .`);
}

/** `# rdf:type — 330 total, sample of 5` and the triples under it. */
function renderInbound(
  subject: string,
  group: InboundGroup,
  namer: Namer,
): string[] {
  const predicate = renderTerm(group.predicate, namer);
  const total = group.count.toLocaleString("en-US");
  // An empty `subjects` means two different things, and conflating them told a
  // lie: at `summary` EVERY group is empty because the level exhibits none, so
  // claiming "none individually addressable" there libelled perfectly nameable
  // subjects. Only a level that WOULD have shown exemplars can conclude that
  // none exist.
  const exhibits = group.exhibits ?? 0;
  const note =
    exhibits > 0 && group.subjects.length === 0 && group.count > 0
      ? `# ${predicate} — ${total} total, none individually addressable; use the noun's list verb`
      : group.sampled
        ? `# ${predicate} — ${total} total, sample of ${group.subjects.length}; use the noun's list verb for the full set`
        : group.truncated
          ? `# ${predicate} — ${total} total, showing ${group.subjects.length}`
          : `# ${predicate} — ${total}`;
  return [
    note,
    ...group.subjects.map(
      (s) => `${renderTerm(s, namer)} ${predicate} ${subject} .`,
    ),
  ];
}

/**
 * Render an entity's neighbourhood as a Turtle document.
 *
 * @param result - The neighbourhood projection to serialize.
 * @param prefixes - The store's merged prefix map, for the `@prefix` header.
 * @returns A Turtle document: header, the subject's own triples, its inlined
 *   blank nodes, then the edges pointing at it.
 */
export function toTurtle(result: InspectResult, prefixes: Prefixes): string {
  const namer = createNamer(prefixes, result.iris);
  const subject = namer.writeIri(result.uri);
  const body: string[] = [];

  // The subject's own triples, one predicate per line.
  const predicates: string[] = [];
  for (const group of result.groups) {
    const predicate = renderTerm(group.predicate, namer);
    // Blank objects are written as their inlined records instead, so they are
    // skipped here — emitting both would assert the same edge twice.
    const objects = group.objects.filter((o) => o.termType !== "BlankNode");
    // A group of blank objects is written further down, as its records — and
    // says there that it was cut.
    if (objects.length === 0) continue;
    const keyword = group.predicate.value === RDF_TYPE ? "a" : predicate;
    // Notes are folded INTO the element, above its statement, so the `;` the
    // join appends always lands on the statement line. Pushed as siblings they
    // would each take a separator of their own — into a comment, which runs to
    // end of line and eats it.
    const notes = [
      cutNote(group, namer),
      ...objects.map((o) => truncationNote(keyword, o)),
    ].filter((n): n is string => n !== undefined);
    const rendered = objects.map((o) => renderTerm(o, namer)).join(", ");
    predicates.push([...notes, `  ${keyword} ${rendered}`].join("\n"));
  }
  for (const [via, records] of Object.entries(result.nested)) {
    const group = result.groups.find(
      (g) => (g.predicate.prefixed ?? g.predicate.value) === via,
    );
    const hasNamed = group?.objects.some((o) => o.termType !== "BlankNode");
    // Said once per predicate: a group with named objects too said it above.
    const note = group && !hasNamed ? cutNote(group, namer) : undefined;
    predicates.push(
      [
        ...(note ? [note] : []),
        `  ${namer.writeKey(via)}\n    ${records.map((r) => renderNested(r, namer)).join(",\n    ")}`,
      ].join("\n"),
    );
  }
  if (predicates.length > 0) {
    body.push(`${subject}\n${predicates.join(" ;\n")} .`);
  }

  if (result.inbound.length > 0) {
    body.push("", "# ── referenced by ──");
    for (const group of result.inbound) {
      body.push(...renderInbound(subject, group, namer));
    }
  }

  const text = body.join("\n");
  const header = declarePrefixes(namer.used, prefixes);
  return [...header, "", text].join("\n").trimEnd();
}
