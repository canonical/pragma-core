import { describe, expect, it } from "vitest";
import { describeSource, parseSource } from "./source.js";

const root = "/work/project";
const parse = (spec: string, git = {}) => parseSource(spec, git, root, root);

describe("reading a source", () => {
  it("reads a path relative to the project, with forward slashes", () => {
    expect(parse("./vendor/terms")).toEqual({
      kind: "path",
      path: "vendor/terms",
    });
    expect(parseSource("terms", {}, root, `${root}/sub`)).toEqual({
      kind: "path",
      path: "sub/terms",
    });
  });

  it("keeps a global path absolute", () => {
    expect(parseSource("./x", {}, undefined, "/home/u")).toEqual({
      kind: "path",
      path: "/home/u/x",
    });
  });

  it("reads npm names and ranges", () => {
    expect(parse("npm:@org/terms@^1.2.0")).toEqual({
      kind: "npm",
      name: "@org/terms",
      range: "^1.2.0",
    });
    expect(parse("npm:terms")).toEqual({ kind: "npm", name: "terms" });
    expect(() => parse("npm:terms@latest")).toThrow(/not a version or range/);
    expect(() => parse("npm:../x")).toThrow(/not an npm package name/);
  });

  it("reads a git URL with its options", () => {
    expect(
      parse("git+https://example.test/org/repo.git", {
        tag: "v1.0.0",
        subpath: "packages/terms/",
      }),
    ).toEqual({
      kind: "git",
      url: "https://example.test/org/repo.git",
      tag: "v1.0.0",
      subpath: "packages/terms",
    });
  });

  it("refuses a git URL beginning with -, before git ever runs", () => {
    expect(() => parse("--upload-pack=touch$IFS/pwned://x")).toThrow(
      /begins with "-"/,
    );
    expect(() => parse("-oProxyCommand=evil://host/repo")).toThrow(
      /begins with "-"/,
    );
  });

  it("refuses transports outside file, https and ssh", () => {
    // No `://`, so it is read as a folder path and never reaches git.
    expect(parse("ext::sh -c touch% /tmp/pwned").kind).toBe("path");
    expect(() => parse("git://example.test/repo.git")).toThrow(
      /must use file:\/\/, https:\/\/, ssh:\/\//,
    );
    expect(() => parse("http://example.test/repo.git")).toThrow(/must use/);
  });

  it("refuses a credential the lock would record", () => {
    expect(() => parse("https://ghp_TOKEN@example.test/repo.git")).toThrow(
      /carries a credential/,
    );
    expect(() => parse("ssh://u:pw@example.test/repo.git")).toThrow(
      /carries a credential/,
    );
    expect(parse("ssh://git@example.test/repo.git")).toMatchObject({
      kind: "git",
    });
  });

  it("refuses bad git options", () => {
    const url = "https://example.test/r.git";
    expect(() => parse(url, { tag: "a", branch: "b" })).toThrow(/at most one/);
    expect(() => parse(url, { tag: "-x" })).toThrow(/not a git ref name/);
    expect(() => parse(url, { branch: "a..b" })).toThrow(/not a git ref name/);
    expect(() => parse(url, { rev: "abc123" })).toThrow(/full commit SHA/);
    expect(() => parse(url, { subpath: "../up" })).toThrow(
      /inside the repository/,
    );
    expect(() => parse(url, { subpath: "/abs" })).toThrow(
      /inside the repository/,
    );
    expect(() => parse("./local", { tag: "v1" })).toThrow(
      /only apply to a git source/,
    );
  });

  it("describes a source without its credentials", () => {
    expect(
      describeSource({
        kind: "git",
        url: "https://example.test/r.git",
        rev: "a".repeat(40),
        subpath: "p",
      }),
    ).toBe("https://example.test/r.git rev aaaaaaaaaaaa subpath p");
    expect(describeSource({ kind: "npm", name: "x", range: "^1.0.0" })).toBe(
      "npm:x@^1.0.0",
    );
  });
});
