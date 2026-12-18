import { describe, expect, it } from "vitest";
import {
  camelize,
  pluralize,
  pluralizeSingular,
  stripVerbPrefix,
} from "./nameMap.js";

describe("pluralize", () => {
  it("applies the suffix rules", () => {
    expect(pluralize("edge")).toBe("edges");
    expect(pluralize("style")).toBe("styles");
    expect(pluralize("category")).toBe("categories");
    expect(pluralize("implementationLibrary")).toBe("implementationLibraries");
    expect(pluralize("switch")).toBe("switches");
    expect(pluralize("box")).toBe("boxes");
  });

  it("leaves names already ending in s unchanged", () => {
    expect(pluralize("cases")).toBe("cases");
    expect(pluralize("donts")).toBe("donts");
    expect(pluralize("extends")).toBe("extends");
  });

  it("handles irregular plurals", () => {
    expect(pluralize("child")).toBe("children");
    expect(pluralize("person")).toBe("people");
    expect(pluralize("grandChild")).toBe("grandChildren");
  });

  it("preserves the case of a capitalized irregular", () => {
    expect(pluralize("Child")).toBe("Children");
    expect(pluralize("Person")).toBe("People");
  });
});

describe("pluralizeSingular", () => {
  it("adds es to a name ending in s", () => {
    expect(pluralizeSingular("status")).toBe("statuses");
    expect(pluralizeSingular("lens")).toBe("lenses");
    expect(pluralizeSingular("solutionReadiness")).toBe("solutionReadinesses");
  });

  it("follows pluralize for every other name", () => {
    expect(pluralizeSingular("box")).toBe("boxes");
    expect(pluralizeSingular("category")).toBe("categories");
    expect(pluralizeSingular("person")).toBe("people");
    expect(pluralizeSingular("sku")).toBe("skus");
  });
});

describe("stripVerbPrefix", () => {
  it("strips has/is verb prefixes", () => {
    expect(stripVerbPrefix("hasEdge")).toBe("edge");
    expect(stripVerbPrefix("isDraft")).toBe("draft");
    expect(stripVerbPrefix("hasModifierFamily")).toBe("modifierFamily");
  });

  it("lower-cases a leading acronym as one word", () => {
    expect(stripVerbPrefix("hasURL")).toBe("url");
    expect(stripVerbPrefix("hasHTTPHeader")).toBe("httpHeader");
  });

  it("leaves non-verb names alone", () => {
    expect(stripVerbPrefix("name")).toBe("name");
    expect(stripVerbPrefix("history")).toBe("history"); // not "has" + Word
    expect(stripVerbPrefix("island")).toBe("island");
  });
});

describe("camelize", () => {
  it("lowercases the first character", () => {
    expect(camelize("Component")).toBe("component");
    expect(camelize("ImplementationLibrary")).toBe("implementationLibrary");
    expect(camelize("X")).toBe("x");
  });

  it("lowercases a leading run of capitals as one word", () => {
    expect(camelize("SKU")).toBe("sku");
    expect(camelize("HTTPServer")).toBe("httpServer");
    expect(camelize("IOStream")).toBe("ioStream");
    expect(camelize("HTTP2Server")).toBe("http2Server");
  });

  it.each([
    ["URLs", "urls"],
    ["ABCs", "abcs"],
    ["SKUs", "skus"],
    ["IDs", "ids"],
    ["HTMLToPDF", "htmlToPDF"],
    ["ISO8601Date", "iso8601Date"],
    ["X509Cert", "x509Cert"],
    ["HTTP2Server", "http2Server"],
    ["iOS", "iOS"],
    ["Us", "us"],
  ])("camelizes %s as %s", (name, expected) => {
    expect(camelize(name)).toBe(expected);
  });

  it("leaves a name without a leading capital alone", () => {
    expect(camelize("_Thing")).toBe("_Thing");
    expect(camelize("thing")).toBe("thing");
  });
});
