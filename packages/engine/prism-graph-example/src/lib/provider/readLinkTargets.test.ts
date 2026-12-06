import { describe, expect, it } from "vitest";
import readLinkTargets from "./readLinkTargets.js";

describe("readLinkTargets", () => {
  it("reads inline links, bracketed targets, images and autolinks, in order", () => {
    expect(
      readLinkTargets(
        'See [a](x:a), ![b]( <x:b> "title"), <x:c>, [d](https://d.example/#d) and x:e.',
        100,
      ),
    ).toEqual(["x:a", "x:b", "x:c", "https://d.example/#d"]);
  });

  it("reads no bare text, and counts an empty target as read", () => {
    expect(readLinkTargets("x:a <not a link> [e](<>) [f](x:f)", 1)).toEqual([]);
    expect(readLinkTargets("x:a <not a link> [e](<>) [f](x:f)", 2)).toEqual([
      "x:f",
    ]);
  });

  it("reads only the first `limit` links", () => {
    expect(readLinkTargets("[1](x:1) [2](x:2) [3](x:3)", 2)).toEqual([
      "x:1",
      "x:2",
    ]);
  });
});

describe("readLinkTargets, what is not a link", () => {
  it("reads no target without its bracketed text", () => {
    expect(readLinkTargets("orphan ](x:a) and [ok](x:b)", 100)).toEqual([
      "x:b",
    ]);
  });

  it("reads no link inside a code span, of any fence length", () => {
    expect(
      readLinkTargets(
        "`[a](x:a)` ``<x:b> ` [c](x:c)`` ` [d](x:d) and `` [e](x:e)",
        100,
      ),
    ).toEqual(["x:d", "x:e"]);
  });

  it("reads no link behind a backslash, but one behind an escaped backslash", () => {
    expect(
      readLinkTargets("\\[a](x:a) \\<x:b> \\\\[c](x:c) [\\]d](x:d)", 100),
    ).toEqual(["x:c", "x:d"]);
  });
});
