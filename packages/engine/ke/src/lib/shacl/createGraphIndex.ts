import type { Quad, Term } from "../types.js";
import formatTerm from "./formatTerm.js";
import type { GraphIndex, Reification } from "./types.js";

/** Appends a term to the list held under two keys, creating the maps as needed. */
function addEntry(
  index: Map<string, Map<string, Term[]>>,
  outer: string,
  inner: string,
  term: Term,
): void {
  let byInner = index.get(outer);
  if (!byInner) {
    byInner = new Map();
    index.set(outer, byInner);
  }
  const terms = byInner.get(inner);
  if (terms) {
    terms.push(term);
  } else {
    byInner.set(inner, [term]);
  }
}

/**
 * Index the triples of a shapes graph by subject and by object, and its
 * reifiers by the triple they reify.
 */
export default function createGraphIndex(
  quads: Quad[],
  reifications: Reification[],
): GraphIndex {
  const bySubject = new Map<string, Map<string, Term[]>>();
  const byObject = new Map<string, Map<string, Term[]>>();
  const byPredicate = new Map<string, Map<string, Term>>();
  const byTriple = new Map<string, Term[]>();

  for (const quad of quads) {
    const predicate = quad.predicate.value;
    const subjectKey = formatTerm(quad.subject);
    addEntry(bySubject, subjectKey, predicate, quad.object);
    addEntry(byObject, formatTerm(quad.object), predicate, quad.subject);
    let subjects = byPredicate.get(predicate);
    if (!subjects) {
      subjects = new Map();
      byPredicate.set(predicate, subjects);
    }
    subjects.set(subjectKey, quad.subject);
  }

  const tripleKey = (subject: Term, predicate: string, object: Term) =>
    `${formatTerm(subject)} <${predicate}> ${formatTerm(object)}`;

  for (const { reifier, subject, predicate, object } of reifications) {
    const key = tripleKey(subject, predicate, object);
    byTriple.set(key, [...(byTriple.get(key) ?? []), reifier]);
  }

  return {
    findObjects: (subject, predicate) => [
      ...(bySubject.get(formatTerm(subject))?.get(predicate) ?? []),
    ],
    findSubjects: (predicate, object) => [
      ...(byObject.get(formatTerm(object))?.get(predicate) ?? []),
    ],
    findSubjectsWith: (predicate) => [
      ...(byPredicate.get(predicate)?.values() ?? []),
    ],
    findReifiers: (subject, predicate, object) => [
      ...(byTriple.get(tripleKey(subject, predicate, object)) ?? []),
    ],
  };
}
