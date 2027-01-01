import { createStore, type Store } from "@canonical/ke";
import { loadEngine } from "@canonical/ke/node";
import { describe, expect, it } from "vitest";
import storeRefusal from "./storeRefusal.js";

const PREFIXES = `
@prefix ex: <http://example.org/> .
@prefix sh: <http://www.w3.org/ns/shacl#> .`;

/** A shape that asks every ex:C for a name, at the given severity. */
const shape = (severity: string, message: string) => `${PREFIXES}
ex:S a sh:NodeShape ; sh:targetClass ex:C ;
  sh:property [ sh:path ex:name ; sh:minCount 1 ; sh:severity sh:${severity} ; sh:message "${message}" ] .`;

const NAMELESS = "ex:a a ex:C . ex:b a ex:C .";

const RECURSIVE = `${PREFIXES}
ex:S a sh:NodeShape ; sh:targetNode ex:a ; sh:node ex:S .`;

const storeOf = async (
  content: string,
  validation: "off" | "report" | "enforce" = "enforce",
): Promise<Store> =>
  createStore({
    engine: await loadEngine(),
    sources: [{ content }],
    prefixes: { ex: "http://example.org/" },
    validation,
  });

describe("storeRefusal", () => {
  it("refuses an enforcing store whose run has violations, naming the count and the first", async () => {
    const store = await storeOf(
      `${shape("Violation", "A thing needs a name")}\n${NAMELESS}`,
    );

    const refusal = storeRefusal(store);

    expect(refusal).toMatchObject({ reason: "violations", violations: 2 });
    expect(refusal?.message).toMatch(
      /^The store does not conform to its shapes: 2 violations, the first on .+, ex:name: A thing needs a name\. Query `validation` for the report\.$/,
    );
    expect(refusal?.details).toEqual({
      first: {
        focus: expect.stringMatching(/^http:\/\/example\.org\/[ab]$/),
        path: "ex:name",
        message: "A thing needs a name",
      },
    });
  });

  it("counts one violation in the singular and keeps a message's own full stop", async () => {
    const store = await storeOf(
      `${shape("Violation", "A thing needs a name.")}\nex:a a ex:C .`,
    );

    expect(storeRefusal(store)?.message).toBe(
      "The store does not conform to its shapes: 1 violation, the first on ex:a, ex:name: A thing needs a name. Query `validation` for the report.",
    );
  });

  it("names the thing alone, and no focus IRI, for a violation on a blank node with no path", async () => {
    const store = await storeOf(`${PREFIXES}
ex:S a sh:NodeShape ; sh:targetObjectsOf ex:part ; sh:class ex:C .
ex:a ex:part [ ex:name "a part" ] .`);

    const refusal = storeRefusal(store);

    expect(refusal?.message).toMatch(
      /^The store does not conform to its shapes: 1 violation, the first on [^,]+: /,
    );
    expect(refusal?.details).toMatchObject({
      first: { focus: null, path: null },
    });
  });

  it("refuses an enforcing store whose run could not complete", async () => {
    const store = await storeOf(RECURSIVE);

    const refusal = storeRefusal(store);

    expect(refusal).toEqual({
      reason: "failed",
      message: `The store could not validate its data: ${store.validation?.error}`,
      violations: 0,
      details: { error: store.validation?.error },
    });
    expect(store.validation?.error).toBeDefined();
  });

  it("does not refuse an enforcing store that conforms, or whose results are all below a violation", async () => {
    const conforming = await storeOf(
      `${shape("Violation", "A thing needs a name")}\nex:a a ex:C ; ex:name "a" .`,
    );
    const warned = await storeOf(
      `${shape("Warning", "A thing needs a name")}\n${NAMELESS}`,
    );

    expect(storeRefusal(conforming)).toBeUndefined();
    expect(warned.validation?.results).toHaveLength(2);
    expect(storeRefusal(warned)).toBeUndefined();
  });

  it("never refuses a store that does not enforce its shapes", async () => {
    const content = `${shape("Violation", "A thing needs a name")}\n${NAMELESS}`;

    expect(storeRefusal(await storeOf(content, "report"))).toBeUndefined();
    expect(storeRefusal(await storeOf(content, "off"))).toBeUndefined();
  });

  it("answers with the same refusal each time it is asked about a store", async () => {
    const store = await storeOf(
      `${shape("Violation", "A thing needs a name")}\n${NAMELESS}`,
    );

    expect(storeRefusal(store)).toBe(storeRefusal(store));
  });
});
