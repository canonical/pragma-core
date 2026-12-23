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

describe("readLinkTargets, CommonMark details", () => {
  it("reads link text with balanced brackets", () => {
    expect(readLinkTargets("[[a]](x:a) and [a [b] c](x:b)", 100)).toEqual([
      "x:a",
      "x:b",
    ]);
  });

  it("reads a target with escaped or balanced parentheses", () => {
    expect(
      readLinkTargets("[a](x:a\\(1\\)) [b](x:b(2)) [c](x:c) d)", 100),
    ).toEqual(["x:a(1)", "x:b(2)", "x:c"]);
  });

  it("reads no link without its closing parenthesis or bracket", () => {
    expect(
      readLinkTargets(
        '[a](x:a b) [b](<x b> [c](x:(c [d](x:d "title") [e](x:e',
        100,
      ),
    ).toEqual(["x:d"]);
  });

  it("reads a title with an escaped quote, and no link whose title never closes", () => {
    expect(readLinkTargets('[f](x:f "a \\" b") [g](x:g "open', 100)).toEqual([
      "x:f",
    ]);
  });

  it("drops a link the read limit cuts, rather than read part of its target", () => {
    const filler = "x".repeat(100_000 - "[a](x:a".length);
    expect(readLinkTargets(`${filler}[a](x:abc)`, 100)).toEqual([]);
  });

  it("reads the inner link of a link, and no link across a blank line", () => {
    expect(readLinkTargets("[a [b](x:b) c](x:a)", 100)).toEqual(["x:b"]);
    expect(readLinkTargets("[a\n \nb](x:a) [c\nd](x:c)", 100)).toEqual(["x:c"]);
  });

  it("reads an unclosed bracketed target and an unclosed autolink as nothing", () => {
    expect(readLinkTargets("[a](<x:a [b](x:b) <x:c", 100)).toEqual(["x:b"]);
  });

  it("reads only the text's first 100,000 code units", () => {
    const filler = "x".repeat(100_000);
    expect(readLinkTargets(`[a](x:a) ${filler} [b](x:b)`, 100)).toEqual([
      "x:a",
    ]);
  });

  it("reads adversarial backtick runs, brackets and backslashes in one pass", () => {
    // Backtick runs of every length from 1 up, none closed, then brackets
    // that never close and a backslash run: the shapes that made the old
    // patterns backtrack.
    const runs = Array.from({ length: 400 }, (_, i) => "`".repeat(i + 1)).join(
      "a",
    );
    const text = `${runs}${"[".repeat(5_000)}${"\\".repeat(5_000)}<${"a".repeat(5_000)} [z](x:z)`;
    expect(readLinkTargets(text, 100)).toEqual(["x:z"]);
    // 20,000 runs of one backtick pair into 10,000 code spans.
    expect(readLinkTargets(`${"`a".repeat(20_000)} [z](x:z)`, 100)).toEqual([
      "x:z",
    ]);
  });
});
