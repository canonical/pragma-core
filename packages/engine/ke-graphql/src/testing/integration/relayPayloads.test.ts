// =============================================================================
// The payloads Relay's network layer receives, through a compiled schema and
// a live store: how many payloads a plain operation and a deferred one yield,
// what each one carries, and that every payload is plain data, equal in content
// to its clone and to a message that carries it to another thread.
// =============================================================================

import { createTestStore } from "@canonical/ke/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type CompilerResult, compile } from "../../lib/compiler/index.js";
import {
  adaptToRelayPayloads,
  executeLocal,
  type RelayLegacyPayload,
} from "../../lib/execution/index.js";
import type { CompilerContext } from "../../lib/shared/index.js";
import {
  assertData,
  assertPresent,
  bootStore,
  DOCUMENTS_DEFERRED_QUERY,
  DOCUMENTS_TTL,
  DS_REALISTIC_TTL,
  nodesOf,
  PREFIXES,
} from "../index.js";

const MAPPINGS = {
  "ds:hasSubcomponent": { graphqlName: "subcomponents" },
};

const BUTTON = "ds:global.component.button";
const DEFERRED = `
  query ButtonQuery {
    component(uri: "${BUTTON}") {
      name
      ... DeferredSummary @defer(label: "summary")
    }
  }
  fragment DeferredSummary on Component {
    summary
    tier { name }
  }
`;
// A negative page size is refused by the field, inside the deferred fragment.
const DEFERRED_FAILING = `
  query ButtonQuery {
    component(uri: "${BUTTON}") {
      name
      ... Failing @defer(label: "failing")
    }
  }
  fragment Failing on Component {
    subcomponents(first: -1) { edges { node { uri } } }
  }
`;

const LIST = "{ components(first: 3) { edges { node { uri name } } } }";
const SEARCH = `{ search(text: "Button") { edges { node { uri } } } }`;
// The component is nullable, so the refused field leaves data beside the error.
const FAILING_FIELD = `{
  component(uri: "${BUTTON}") {
    name
    subcomponents(first: -1) { edges { node { uri } } }
  }
}`;

let incremental: CompilerResult;
let plain: CompilerResult;
let context: () => CompilerContext;
let cleanup: () => void;

beforeAll(async () => {
  const test = await createTestStore({
    ttl: DS_REALISTIC_TTL,
    prefixes: PREFIXES,
  });
  cleanup = test.cleanup;
  incremental = await compile(test.store, {
    incremental: true,
    mappings: MAPPINGS,
  });
  plain = await compile(test.store, { mappings: MAPPINGS });
  context = () => incremental.createContext(test.store);
});

afterAll(() => cleanup());

/** Every payload the operation yields for Relay. */
const collectPayloads = async (
  api: CompilerResult,
  source: string,
  contextValue: CompilerContext = context(),
): Promise<RelayLegacyPayload[]> => {
  const result = await executeLocal({
    schema: api.schema,
    source,
    contextValue,
  });
  const payloads: RelayLegacyPayload[] = [];
  for await (const payload of adaptToRelayPayloads(result)) {
    payloads.push(payload);
  }
  return payloads;
};

/**
 * The places of `value` that are not plain data: anything but null, a string,
 * a number, a boolean, an array, or an object whose prototype is
 * `Object.prototype` or null. An equality check alone would accept an Error
 * instance on both sides.
 */
const findPlacesNotPlain = (value: unknown, place = "$"): string[] => {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return [];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) =>
      findPlacesNotPlain(item, `${place}[${index}]`),
    );
  }
  if (typeof value !== "object") {
    return [place];
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    return [place];
  }
  return Object.entries(value).flatMap(([key, member]) =>
    findPlacesNotPlain(member, `${place}.${key}`),
  );
};

/** Asserts that each payload is plain data, equal in content to its clone. */
const expectPlainData = (payloads: RelayLegacyPayload[]): void => {
  expect(payloads.length).toBeGreaterThan(0);
  for (const payload of payloads) {
    expect(findPlacesNotPlain(payload)).toEqual([]);
    expect(structuredClone(payload)).toEqual(payload);
  }
};

describe("the plain-data check of these tests", () => {
  it("names the place of an Error, of a class instance, of undefined and of a function", () => {
    class Custom {}
    expect(
      findPlacesNotPlain({
        errors: [new Error("instance")],
        data: { a: [1, "two", true, null], b: new Custom(), c: undefined },
        call: () => {},
      }),
    ).toEqual(["$.errors[0]", "$.data.b", "$.data.c", "$.call"]);
  });
});

describe.each([
  { schema: "without @defer", api: () => plain },
  { schema: "with @defer", api: () => incremental },
])("a plain operation, for Relay (schema compiled $schema)", ({ api }) => {
  it("yields exactly one payload for a list query, with its data and the final mark", async () => {
    const payloads = await collectPayloads(api(), LIST);

    expect(payloads).toHaveLength(1);
    const payload = payloads[0];
    assertPresent(payload, "the payload");
    expect(Object.keys(payload)).toEqual(["data", "extensions"]);
    expect(payload.extensions).toEqual({ is_final: true });
    expect(payload.data).toEqual({
      components: {
        edges: [
          {
            node: {
              uri: "https://ds.canonical.com/global.component.button",
              name: "Button",
            },
          },
        ],
      },
    });
    expectPlainData(payloads);
  });

  it("yields exactly one payload for a search query", async () => {
    const payloads = await collectPayloads(api(), SEARCH);

    expect(payloads).toHaveLength(1);
    const found = payloads[0]?.data?.search as { edges: unknown[] };
    expect(found.edges).toHaveLength(3);
    expect(payloads[0]?.errors).toBeUndefined();
    expectPlainData(payloads);
  });

  it("yields the data beside the error of a field that fails, the error as a plain object", async () => {
    const payloads = await collectPayloads(api(), FAILING_FIELD);

    expect(payloads).toEqual([
      {
        data: { component: null },
        errors: [
          {
            message: 'Argument "first" must be a non-negative integer',
            locations: [{ line: 4, column: 5 }],
            path: ["component", "subcomponents"],
          },
        ],
        extensions: { is_final: true },
      },
    ]);
    expectPlainData(payloads);
  });

  it("yields one payload without data for a document that does not parse", async () => {
    const payloads = await collectPayloads(api(), "{ components");

    expect(payloads).toHaveLength(1);
    const payload = payloads[0];
    assertPresent(payload, "the payload");
    expect(Object.keys(payload)).toEqual(["errors", "extensions"]);
    expect(payload.errors).toEqual([
      {
        message: "Syntax Error: Expected Name, found <EOF>.",
        locations: [{ line: 1, column: 13 }],
      },
    ]);
    expectPlainData(payloads);
  });
});

describe("a deferred fragment, for Relay", () => {
  it("yields the initial payload without a path, then the fragment with its path and label, the last one marked final", async () => {
    const payloads = await collectPayloads(incremental, DEFERRED);

    expect(payloads.length).toBeGreaterThan(1);
    const initial = payloads[0];
    assertPresent(initial, "the initial payload");
    assertData(initial);
    expect(initial.path).toBeUndefined();
    expect(initial.extensions).toBeUndefined();
    expect((initial.data.component as Record<string, unknown>).name).toBe(
      "Button",
    );
    const last = payloads.at(-1);
    assertPresent(last, "the final deferred payload");
    assertData(last);
    expect(last.path).toEqual(["component"]);
    expect(last.label).toBe("summary");
    expect(last.extensions?.is_final).toBe(true);
    expect(last.data.summary).toBe("Primary action trigger.");
    expectPlainData(payloads);
  });

  it("yields the error of a fragment that fails as a plain object with its message, locations and path", async () => {
    const payloads = await collectPayloads(incremental, DEFERRED_FAILING);

    const failed = payloads.find((payload) => payload.errors !== undefined);
    assertPresent(failed, "the payload of the failed fragment");
    expect(failed.label).toBe("failing");
    expect(failed.errors).toEqual([
      {
        message: 'Argument "first" must be a non-negative integer',
        locations: [{ line: 9, column: 5 }],
        path: ["component", "subcomponents"],
      },
    ]);
    expect(payloads.at(-1)?.extensions?.is_final).toBe(true);
    expectPlainData(payloads);
  });
});

describe("a deferred operation over a store that enforces its shapes, for Relay", () => {
  it("yields one final payload that holds the deferred data", async () => {
    const { store, api } = await bootStore(DOCUMENTS_TTL, {
      incremental: true,
      validation: "enforce",
    });

    const payloads = await collectPayloads(
      api,
      DOCUMENTS_DEFERRED_QUERY,
      api.createContext(store),
    );

    expect(payloads).toHaveLength(1);
    const payload = payloads[0];
    assertPresent(payload, "the payload");
    expect(payload.path).toBeUndefined();
    expect(payload.extensions).toEqual({ is_final: true });
    expect(
      nodesOf<{ title: string }>(payload.data?.docs).map(({ title }) => title),
    ).toEqual(["One", "Two", "Three"]);
    expectPlainData(payloads);
  });
});
