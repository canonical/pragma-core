import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import createStore from "../lib/createStore.js";
import { sparql } from "../lib/sparql.js";
import { expectAsk } from "../testing/index.js";
import loadEngine from "./loadEngine.js";
import readSources from "./readSources.js";

let cwd: string;

beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), "ke-read-sources-"));
});

afterEach(() => {
  rmSync(cwd, { recursive: true });
});

/** Write files under `cwd`, each holding its own name. */
function writeFiles(...names: string[]): void {
  for (const name of names) {
    mkdirSync(dirname(join(cwd, name)), { recursive: true });
    writeFileSync(join(cwd, name), `text of ${name}`);
  }
}

/** The paths of the sources, under `cwd`. */
const pathsOf = (patterns: string[]) =>
  readSources({ patterns, cwd }).map(({ label }) =>
    relative(cwd, label as string),
  );

describe("readSources", () => {
  it("gives the text, the format and the absolute path of a file", () => {
    writeFiles("a.ttl");

    expect(readSources({ patterns: ["a.ttl"], cwd })).toEqual([
      { content: "text of a.ttl", format: "turtle", label: join(cwd, "a.ttl") },
    ]);
  });

  it.each([
    [".ttl", "turtle"],
    [".nt", "ntriples"],
    [".ntriples", "ntriples"],
    [".nq", "nquads"],
    [".nquads", "nquads"],
    [".rdf", "rdfxml"],
    [".xml", "rdfxml"],
    [".rdfxml", "rdfxml"],
    [".TTL", "turtle"],
  ])("reads a %s file as %s", (extension, format) => {
    writeFiles(`data${extension}`);

    expect(
      readSources({ patterns: [`data${extension}`], cwd })[0]?.format,
    ).toBe(format);
  });

  it("gives every source the graph and the format of the options", () => {
    writeFiles("a.ttl", "b.txt");

    expect(
      readSources({
        patterns: ["a.ttl", "b.txt"],
        cwd,
        format: "nquads",
        graph: "urn:test:graph",
      }).map(({ format, graph }) => ({ format, graph })),
    ).toEqual([
      { format: "nquads", graph: "urn:test:graph" },
      { format: "nquads", graph: "urn:test:graph" },
    ]);
  });

  it("sorts the matches of a glob by path and keeps the order of the patterns", () => {
    writeFiles("a/x.ttl", "b.ttl", "a.ttl", "z.ttl");

    expect(pathsOf(["z.ttl", "**/*.ttl"])).toEqual([
      "z.ttl",
      "a.ttl",
      "a/x.ttl",
      "b.ttl",
      "z.ttl",
    ]);
  });

  it.each(["?.ttl", "[ab].ttl", "*.ttl"])("reads %s as a glob", (pattern) => {
    writeFiles("a.ttl", "b.ttl");

    expect(pathsOf([pattern])).toEqual(["a.ttl", "b.ttl"]);
  });

  it("gives no source for a glob that matches nothing", () => {
    expect(readSources({ patterns: ["*.ttl"], cwd })).toEqual([]);
  });

  it("takes absolute patterns, and a relative cwd from the process's directory", () => {
    writeFiles("a.ttl");
    const path = join(cwd, "a.ttl");

    for (const options of [
      { patterns: [path], cwd: "/" },
      { patterns: [join(cwd, "*.ttl")], cwd: "/" },
      { patterns: ["a.ttl"], cwd: relative(process.cwd(), cwd) },
      { patterns: ["*.ttl"], cwd: relative(process.cwd(), cwd) },
    ]) {
      expect(readSources(options).map(({ label }) => label)).toEqual([path]);
    }
  });

  it("throws on a path that does not exist, and names the file", () => {
    expect(() => readSources({ patterns: ["missing.ttl"], cwd })).toThrow(
      `ke: cannot read ${join(cwd, "missing.ttl")}: ENOENT`,
    );
  });

  it.each(["notes.md", "README"])(
    "throws on %s, whose extension names no format, and names the file",
    (name) => {
      writeFiles(name);
      const message = `ke: the extension of ${join(cwd, name)} names no RDF format: use one of .ttl, .nt, .ntriples, .nq, .nquads, .rdf, .xml, .rdfxml, or give readSources() a format`;

      expect(() => readSources({ patterns: [name], cwd })).toThrow(message);
      expect(() => readSources({ patterns: ["*"], cwd })).toThrow(message);
    },
  );

  it("throws on a directory a glob matches, and names it", () => {
    writeFiles("sub/a.ttl");

    expect(() => readSources({ patterns: ["*"], cwd })).toThrow(
      `the extension of ${join(cwd, "sub")} names no RDF format`,
    );
    expect(() =>
      readSources({ patterns: ["*"], cwd, format: "turtle" }),
    ).toThrow(`ke: cannot read ${join(cwd, "sub")}: EISDIR`);
  });

  it("gives sources a store loads in their format and graph", async () => {
    writeFileSync(
      join(cwd, "data.rdf"),
      `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"
         xmlns:ex="http://example.org/">
  <rdf:Description rdf:about="http://example.org/s"><ex:p>rdfxml</ex:p></rdf:Description>
</rdf:RDF>`,
    );
    writeFileSync(
      join(cwd, "data.nq"),
      '<http://example.org/s> <http://example.org/p> "nquads" <urn:test:named> .',
    );

    const store = await createStore({
      engine: await loadEngine(),
      sources: readSources({
        patterns: ["data.*"],
        cwd,
        graph: "urn:test:files",
      }),
    });

    for (const query of [
      sparql`ASK { GRAPH <urn:test:files> { ?s <http://example.org/p> "rdfxml" } }`,
      sparql`ASK { GRAPH <urn:test:named> { ?s <http://example.org/p> "nquads" } }`,
    ]) {
      expect(expectAsk(await store.query(query)).result).toBe(true);
    }
  });
});
