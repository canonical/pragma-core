import type { BlankNode, Quad, Quad_Object, Term } from "n3";
import { DataFactory, Writer } from "n3";
import { PREDICATES } from "../constants.js";
import type { GraphStore } from "../graph/index.js";
import type { SerializeOptions } from "./types.js";

/**
 * Local names that are valid in a prefixed name without any escaping.
 * A slash, among others, is not: an IRI that has one stays in full.
 */
const LOCAL_NAME_PATTERN = /^\w(?:[\w.-]*[\w-])?$/;

/**
 * Shorten an IRI to its prefixed form, when that form is valid Turtle.
 *
 * The n3 Writer only shortens names without a dot, while most names here have
 * one (`ds:global.component.button`). It writes a name that already starts
 * with a known prefix as it is, so this runs on the terms before they are
 * written. The written text also holds literals and `@prefix` lines, where
 * the same characters are not an IRI to shorten.
 */
function compactTerm<T extends Term>(
  term: T,
  prefixes: Record<string, string>,
): T {
  // The writer recognizes the full IRI of rdf:type to write it as `a`.
  if (term.termType !== "NamedNode" || term.value === PREDICATES.type) {
    return term;
  }
  for (const [prefix, namespace] of Object.entries(prefixes)) {
    if (!term.value.startsWith(namespace)) continue;
    const localName = term.value.slice(namespace.length);
    if (LOCAL_NAME_PATTERN.test(localName)) {
      return DataFactory.namedNode(`${prefix}:${localName}`) as Term as T;
    }
  }
  return term;
}

/**
 * Group the quads of the blank nodes that can be written inline, by node.
 *
 * Inline syntax has no label, so it fits a node that is the object of exactly
 * one quad. A node that nothing points to, or that several quads point to,
 * keeps its label, and so does one that is only reachable from itself.
 */
function collectInlineBlankNodes(quads: Quad[]): Map<string, Quad[]> {
  const ownQuads = new Map<string, Quad[]>();
  const references = new Map<string, Quad[]>();
  for (const quad of quads) {
    if (quad.subject.termType === "BlankNode") {
      const own = ownQuads.get(quad.subject.value) ?? [];
      ownQuads.set(quad.subject.value, [...own, quad]);
    }
    if (quad.object.termType === "BlankNode") {
      const known = references.get(quad.object.value) ?? [];
      references.set(quad.object.value, [...known, quad]);
    }
  }

  const hasOneReference = (id: string) => references.get(id)?.length === 1;

  const isInCycle = (id: string) => {
    const visited = new Set<string>();
    let current = id;
    while (hasOneReference(current)) {
      if (visited.has(current)) return true;
      visited.add(current);
      const subject = references.get(current)?.[0].subject;
      if (subject?.termType !== "BlankNode") return false;
      current = subject.value;
    }
    return false;
  };

  return new Map(
    [...ownQuads].filter(([id]) => hasOneReference(id) && !isInCycle(id)),
  );
}

/**
 * Indent inline blank nodes to sit under the predicate they belong to.
 *
 * The writer indents their content by two spaces and a subject's predicates by
 * four. It escapes line breaks in literals, so a line break in its output is
 * always layout.
 */
function indentInlineBlankNodes(turtle: string): string {
  return turtle
    .replace(/\n {2}(?=\S)/g, "\n        ")
    .replace(/\n\]/g, "\n    ]");
}

/**
 * Serialize a GraphStore to Turtle format
 *
 * Uses n3 Writer for proper Turtle formatting with:
 * - Prefix declarations
 * - Grouped statements by subject with semicolons
 * - Blank nodes inline where they are used
 * - Proper indentation
 */
export default function serializeToTurtle(
  store: GraphStore,
  options: SerializeOptions,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const quads = store.getQuads();

    if (quads.length === 0) {
      resolve("");
      return;
    }

    const prefixes = options.prefixes.toRecord();
    const writer = new Writer({ prefixes });
    const inlineBlankNodes = collectInlineBlankNodes(quads);

    const toObject = (object: Quad_Object): Quad_Object => {
      const content =
        object.termType === "BlankNode" && inlineBlankNodes.get(object.value);
      return content ? toInline(content) : compactTerm(object, prefixes);
    };

    const toInline = (content: Quad[]): BlankNode =>
      writer.blank(
        content.map((quad) => ({
          predicate: compactTerm(quad.predicate, prefixes),
          object: toObject(quad.object),
        })),
      );

    for (const quad of quads) {
      if (inlineBlankNodes.has(quad.subject.value)) continue;
      writer.addQuad(
        compactTerm(quad.subject, prefixes),
        compactTerm(quad.predicate, prefixes),
        toObject(quad.object),
      );
    }

    writer.end((error, result) => {
      if (error) {
        reject(error);
      } else {
        resolve(indentInlineBlankNodes(result));
      }
    });
  });
}
