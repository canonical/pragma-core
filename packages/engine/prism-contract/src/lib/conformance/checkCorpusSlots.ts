/**
 * Checking a provider serving the conformance corpus: does it answer every
 * slot of every node exactly as the corpus expects?
 */

import { CONFORMANCE_CORPUS } from "./corpus.js";
import type {
  ConformanceExecute,
  ConformanceFact,
  ConformanceSlots,
} from "./types.js";

const FACT = 'name value valueFr: value(lang: "fr") node { uri }';

const QUERY = `query ConformanceSlots($id: ID!) {
  node(id: $id) {
    _meta {
      fields { name property { uri } }
      slots {
        label labelFr: label(lang: "fr")
        category categoryFr: category(lang: "fr")
        description descriptionFr: description(lang: "fr")
        facts { ${FACT} }
        location { ${FACT} } parent { ${FACT} } status { ${FACT} } version { ${FACT} }
      }
    }
  }
}`;

/** A fact as a provider answers it. */
interface AnsweredFact {
  readonly name: string;
  readonly value: string;
  readonly valueFr: string;
  readonly node: { readonly uri: string } | null;
}

/** What one node answers: its class's fields and its slots. */
interface Answer {
  readonly fields: readonly {
    readonly name: string;
    readonly property: { readonly uri: string };
  }[];
  readonly slots: Omit<
    ConformanceSlots,
    "facts" | "location" | "parent" | "status" | "version"
  > & {
    readonly facts: readonly AnsweredFact[];
    readonly location: AnsweredFact | null;
    readonly parent: AnsweredFact | null;
    readonly status: AnsweredFact | null;
    readonly version: AnsweredFact | null;
  };
}

/** The IRI's local name: everything after the last `#` or `/`. */
const localName = (iri: string): string =>
  iri.slice(Math.max(iri.lastIndexOf("#"), iri.lastIndexOf("/")) + 1);

/**
 * Check a provider that serves {@link CONFORMANCE_CORPUS}: ask every node for
 * every slot and compare with what the corpus expects. A fact's name is the
 * provider's own name for the property on the node's class, read from
 * `_meta.fields`, else the property's local name. Returns one line per node
 * that answers differently, naming the node, what was expected and what
 * came back; an empty list means the provider conforms.
 *
 * @note Impure: runs one operation per node through `execute`.
 */
export const checkCorpusSlots = async (
  execute: ConformanceExecute,
): Promise<string[]> => {
  const failures: string[] = [];
  for (const [iri, expected] of Object.entries(CONFORMANCE_CORPUS.expected)) {
    const result = await execute(QUERY, { id: iri });
    const errors = result.errors ?? [];
    const node = result.data?.node as { _meta: Answer } | null | undefined;
    if (errors.length > 0 || node === null || node === undefined) {
      failures.push(
        `${iri}: ${errors.map((error) => error.message).join("; ") || "no node"}`,
      );
      continue;
    }
    const { fields, slots } = node._meta;
    const names = new Map(
      fields.map((field) => [field.property.uri, field.name]),
    );
    const answer = (fact: ConformanceFact | null) =>
      fact === null
        ? null
        : {
            name: names.get(fact.property) ?? localName(fact.property),
            value: fact.value,
            valueFr: fact.valueFr,
            node: fact.node === null ? null : { uri: fact.node },
          };
    // In the order the operation selects, so the two serialize alike.
    const want = JSON.stringify({
      label: expected.label,
      labelFr: expected.labelFr,
      category: expected.category,
      categoryFr: expected.categoryFr,
      description: expected.description,
      descriptionFr: expected.descriptionFr,
      facts: expected.facts.map(answer),
      location: answer(expected.location),
      parent: answer(expected.parent),
      status: answer(expected.status),
      version: answer(expected.version),
    });
    const got = JSON.stringify(slots);
    if (want !== got) {
      failures.push(`${iri}: expected ${want}, got ${got}`);
    }
  }
  return failures;
};
