// =============================================================================
// What was delivered so far, read at a path: what later data adds to graphql's
// own objects, what a failed field leaves out, and that nothing handed out, and
// nothing handed in, is ever changed.
// =============================================================================

import { describe, expect, it } from "vitest";
import trackDelivered from "./trackDelivered.js";

describe("trackDelivered", () => {
  it("answers graphql's own object where nothing was added", () => {
    const node = { title: "T" };

    expect(trackDelivered({ node }).readObject(["node"])).toBe(node);
  });

  it("adds fields to an object, below it and at the root", () => {
    const delivered = trackDelivered({ node: { title: "T", tier: { a: 1 } } });

    delivered.addFields(["node"], { summary: "S" });
    delivered.addFields(["node", "tier"], { b: 2 });
    delivered.addFields([], { other: true });

    expect(delivered.readObject([])).toEqual({
      node: { title: "T", tier: { a: 1, b: 2 }, summary: "S" },
      other: true,
    });
    expect(delivered.readObject(["node", "tier"])).toEqual({ a: 1, b: 2 });
  });

  it("adds fields to an object that itself arrived later", () => {
    const delivered = trackDelivered({ node: {} });

    delivered.addFields(["node"], { tier: { a: 1 } });
    delivered.addFields(["node", "tier"], { b: 2 });

    expect(delivered.readObject(["node"])).toEqual({ tier: { a: 1, b: 2 } });
  });

  it("changes neither the objects it was given nor those it answered", () => {
    const data = { node: { tier: { a: 1 }, list: [{ id: 1 }] } };
    const fields = { extra: { x: 1 } };
    const delivered = trackDelivered(data);

    delivered.addFields(["node"], fields);
    const before = delivered.readObject(["node"]);
    delivered.addFields(["node", "tier"], { b: 2 });
    delivered.addFields(["node", "extra"], { y: 2 });
    delivered.addFields(["node", "list", 0], { late: true });
    delivered.appendItems(["node", "list"], [{ id: 2 }]);

    expect(data).toEqual({ node: { tier: { a: 1 }, list: [{ id: 1 }] } });
    expect(fields).toEqual({ extra: { x: 1 } });
    expect(before).toEqual({
      tier: { a: 1 },
      list: [{ id: 1 }],
      extra: { x: 1 },
    });
    expect(delivered.readObject(["node"])).toEqual({
      tier: { a: 1, b: 2 },
      list: [{ id: 1, late: true }, { id: 2 }],
      extra: { x: 1, y: 2 },
    });
  });

  it("shares what gained nothing instead of copying it", () => {
    // A custom scalar can be an instance of a class, or refer to itself.
    const scalar = new Map([["key", "value"]]);
    const delivered = trackDelivered({ node: { scalar } });

    delivered.addFields(["node"], { summary: "S" });

    expect(delivered.readObject(["node"])?.scalar).toBe(scalar);
  });

  it("adds a field whose response key is __proto__ to a plain object", () => {
    const fields = JSON.parse(`{ "__proto__": "alias" }`);
    const delivered = trackDelivered({ node: { title: "T" } });

    delivered.addFields(["node"], fields);

    const read = delivered.readObject(["node"]);
    expect(Object.keys(read ?? {})).toEqual(["title", "__proto__"]);
  });

  it("answers the index of the first item appended, after those already there", () => {
    const delivered = trackDelivered({ list: ["a", "b"], object: {} });

    expect(delivered.appendItems(["list"], ["c", "d"])).toBe(2);
    expect(delivered.appendItems(["list"], ["e"])).toBe(4);
    expect(delivered.appendItems(["object"], ["x"])).toBe(0);
    expect(delivered.appendItems(["absent", "list"], ["x"])).toBe(0);
    expect(delivered.readObject([])?.list).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("reads and completes an item that was appended", () => {
    const delivered = trackDelivered({ list: [] });

    delivered.appendItems(["list"], [{ id: 1 }]);
    delivered.addFields(["list", 0], { summary: "S" });

    expect(delivered.readObject(["list", 0])).toEqual({ id: 1, summary: "S" });
    expect(delivered.readObject([])).toEqual({
      list: [{ id: 1, summary: "S" }],
    });
  });

  it.each([
    { names: "a list", path: ["list"] },
    { names: "a scalar", path: ["text"] },
    { names: "null", path: ["empty"] },
    { names: "a place below null", path: ["empty", "deeper"] },
    { names: "an absent place", path: ["absent"] },
  ])("answers null for $names", ({ path }) => {
    const delivered = trackDelivered({ list: [], text: "t", empty: null });

    expect(delivered.readObject(path)).toBeNull();
  });

  it("answers null when the initial result had no data", () => {
    expect(trackDelivered(undefined).readObject([])).toBeNull();
  });

  describe("withholdFailed", () => {
    it.each([
      {
        names: "the field that failed",
        data: { node: { bad: null, title: "T" } },
        errorPath: ["node", "bad"],
        read: { node: { title: "T" } },
      },
      {
        names: "the field above it that its error emptied",
        data: { node: { tier: null, title: "T" } },
        errorPath: ["node", "tier", "bad"],
        read: { node: { title: "T" } },
      },
      {
        names: "a field of a list item",
        data: { list: [{ bad: null }, { bad: "fine" }] },
        errorPath: ["list", 0, "bad"],
        read: { list: [{}, { bad: "fine" }] },
      },
      {
        names: "a field of the root",
        data: { bad: null, title: "T" },
        errorPath: ["bad"],
        read: { title: "T" },
      },
    ])("leaves out $names", ({ data, errorPath, read }) => {
      const delivered = trackDelivered(data);

      delivered.withholdFailed(errorPath);

      expect(delivered.readObject([])).toEqual(read);
    });

    it.each([
      {
        names: "a list item that the error emptied",
        data: { list: [null, { id: 2 }] },
        errorPath: ["list", 0, "bad"],
      },
      {
        names: "a field that is not null",
        data: { node: { title: "T" } },
        errorPath: ["node", "title"],
      },
      {
        names: "everything when the field was never delivered",
        data: { node: { title: "T" } },
        errorPath: ["node", "strict"],
      },
      {
        names: "everything for an empty path",
        data: { node: { title: "T" } },
        errorPath: [],
      },
    ])("keeps $names", ({ data, errorPath }) => {
      const delivered = trackDelivered(data);

      delivered.withholdFailed(errorPath);

      expect(delivered.readObject([])).toEqual(data);
    });

    it("leaves out a field that failed in data that arrived later", () => {
      const delivered = trackDelivered({ node: {} });

      delivered.addFields(["node"], { bad: null, summary: "S" });
      delivered.withholdFailed(["node", "bad"]);

      expect(delivered.readObject(["node"])).toEqual({ summary: "S" });
    });

    it("keeps a field that arrives where an earlier error found nothing", () => {
      const delivered = trackDelivered({ node: {} });

      delivered.withholdFailed(["node", "late"]);
      delivered.addFields(["node"], { late: "L" });

      expect(delivered.readObject(["node"])).toEqual({ late: "L" });
    });
  });
});
