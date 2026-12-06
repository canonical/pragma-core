/**
 * Checking a provider serving the conformance corpus: does it answer every
 * slot of every node exactly as the corpus expects?
 */

import { CONFORMANCE_CORPUS } from "./corpus.js";
import type {
  CheckCorpusSlotsOptions,
  ConformanceExecute,
  ConformanceFact,
  ConformanceSlots,
} from "./types.js";

const FACT = 'name value valueFr: value(lang: "fr") node { uri }';

const QUERY = `query ConformanceSlots($id: ID!) {
  node(id: $id) {
    _meta {
      fields { name property { uri } }
      type { _meta { title titleFr: title(lang: "fr") label labelFr: label(lang: "fr") } }
      slots {
        label labelFr: label(lang: "fr")
        category categoryFr: category(lang: "fr")
        description { text mentions { uri } }
        descriptionFr: description(lang: "fr") { text }
        facts { ${FACT} }
        location { ${FACT} } parent { ${FACT} } status { ${FACT} } version { ${FACT} }
      }
    }
  }
}`;

/** `EntitySlots.facts(first:)`'s default, which the operation leaves alone. */
const DEFAULT_FACT_COUNT = 3;

/** A fact as a provider answers it. */
interface AnsweredFact {
  readonly name: string;
  readonly value: string;
  readonly valueFr: string;
  readonly node: { readonly uri: string } | null;
}

/** What one node answers. */
interface Answer {
  readonly fields: readonly {
    readonly name: string;
    readonly property: { readonly uri: string };
  }[];
  readonly type: {
    readonly _meta: {
      readonly title: string;
      readonly titleFr: string;
      readonly label: string | null;
      readonly labelFr: string | null;
    };
  };
  readonly slots: Readonly<Record<string, unknown>>;
}

/** The IRI's local name: everything after the last `#` or `/`. */
const localName = (iri: string): string =>
  iri.slice(Math.max(iri.lastIndexOf("#"), iri.lastIndexOf("/")) + 1);

/**
 * Check a provider that serves {@link CONFORMANCE_CORPUS}: ask every node for
 * every slot, and for its class's title and label, and compare with what the
 * corpus requires, and with what each option in `options.optional` adds.
 *
 * A fact's name is the provider's own: the one `_meta.fields` gives for the
 * property, else the property's local name; and facts come in the order of
 * `_meta.fields`. So the facts are compared as the rule states them, in the
 * provider's own names and field order, not in any one provider's.
 *
 * Returns one line per node that answers differently, naming the node, what
 * was expected and what came back; an empty list means the provider
 * conforms.
 *
 * @note Impure: runs one operation per node through `execute`.
 */
export const checkCorpusSlots = async (
  execute: ConformanceExecute,
  options: CheckCorpusSlotsOptions = {},
): Promise<string[]> => {
  const expectations: [string, ConformanceSlots][] = [
    ...Object.entries(CONFORMANCE_CORPUS.required),
    ...(options.optional ?? []).flatMap((option) =>
      Object.entries(CONFORMANCE_CORPUS.optional[option]),
    ),
  ];
  const failures: string[] = [];
  for (const [iri, expected] of expectations) {
    const result = await execute(QUERY, { id: iri });
    const errors = result.errors ?? [];
    const node = result.data?.node as { _meta: Answer } | null | undefined;
    if (errors.length > 0 || node === null || node === undefined) {
      failures.push(
        `${iri}: ${errors.map((error) => error.message).join("; ") || "no node"}`,
      );
      continue;
    }
    const { fields, type, slots } = node._meta;
    const names = new Map(
      fields.map((field) => [field.property.uri, field.name]),
    );
    const answer = (fact: ConformanceFact | null): AnsweredFact | null =>
      fact === null
        ? null
        : {
            name: names.get(fact.property) ?? localName(fact.property),
            value: fact.value,
            valueFr: fact.valueFr,
            node: fact.node === null ? null : { uri: fact.node },
          };
    // In the order of the class's fields, as `_meta.fields` gives them: the
    // rule, whatever the provider's names and order are.
    const position = new Map(
      fields.map((field, index) => [field.property.uri, index]),
    );
    // A fact's property is one of the class's fields.
    const facts = [...expected.facts]
      .sort(
        (a, b) =>
          (position.get(a.property) as number) -
          (position.get(b.property) as number),
      )
      // Cut to `first`, after the order is the provider's: which facts stay
      // depends on it. The operation leaves `first` at its default.
      .slice(0, DEFAULT_FACT_COUNT)
      .map(answer);
    // In the order the operation selects, so the two serialize alike.
    const want = JSON.stringify({
      type: {
        title: expected.classTitle,
        titleFr: expected.classTitleFr,
        label: expected.classLabel,
        labelFr: expected.classLabelFr,
      },
      slots: {
        label: expected.label,
        labelFr: expected.labelFr,
        category: expected.category,
        categoryFr: expected.categoryFr,
        description:
          expected.description === null
            ? null
            : {
                text: expected.description,
                mentions: expected.mentions.map((uri) => ({ uri })),
              },
        descriptionFr:
          expected.descriptionFr === null
            ? null
            : { text: expected.descriptionFr },
        facts,
        location: answer(expected.location),
        parent: answer(expected.parent),
        status: answer(expected.status),
        version: answer(expected.version),
      },
    });
    const got = JSON.stringify({ type: type._meta, slots });
    if (want !== got) {
      failures.push(`${iri}: expected ${want}, got ${got}`);
    }
  }
  return failures;
};
