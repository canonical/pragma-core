/**
 * Tests for the desk generator (dry-run)
 */

import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { explicitAnswersComplete } from "@canonical/summon-core/projection";
import { dryRun, dryRunWith } from "@canonical/task";
import { describe, expect, it } from "vitest";
import pkg from "../../package.json" with { type: "json" };
import type { DeskAnswers } from "../shared/index.js";
import { generator } from "./index.js";

const answers = (overrides: Partial<DeskAnswers> = {}) =>
  ({
    deskPath: "desk",
    name: "Adoption tracker",
    tabs: ["studio", "journeys", "domain"],
    ...overrides,
  }) satisfies DeskAnswers;

interface WriteFile {
  _tag: "WriteFile";
  path: string;
  content: string;
}

/** Every file the generator writes, by path. */
const files = (input: DeskAnswers): Map<string, string> =>
  new Map(
    dryRun(generator.generate(input))
      .effects.filter((e): e is WriteFile => e._tag === "WriteFile")
      .map((e) => [e.path, e.content]),
  );

/** The list at the top of a desk.js: plain JSON between `const desk =` and the closing `};`. */
const LIST = /^const desk = (\{[\s\S]*?\n\});$/m;
const listOf = (script: string) =>
  JSON.parse(LIST.exec(script)?.[1] ?? "{}") as {
    name: string;
    navigationItems: { key: string; url: string }[];
    archive: unknown[];
  };

/** What a reader sees: the page with its character references read. */
const read = (html: string): string =>
  html
    .replaceAll("&#39;", "'")
    .replaceAll("&#34;", '"')
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");

const here = path.dirname(fileURLToPath(import.meta.url));
const templates = path.join(here, "..", "templates", "desk");
/** The product-design package, where the desk's files and each tab's words are written first. */
const skills = path.join(
  here,
  "..",
  "..",
  "..",
  "..",
  "semantics",
  "product-design",
  "skills",
);

describe("desk generator", () => {
  it("has correct meta information", () => {
    expect(generator.meta.name).toBe("desk");
    expect(generator.meta.version).toBe(pkg.version);
  });

  it("asks for the directory as a positional answer, then the name, tabs and optional components", () => {
    expect(generator.prompts.map((p) => p.name)).toEqual([
      "deskPath",
      "name",
      "tabs",
      "plain",
      "local",
    ]);
    const deskPath = generator.prompts.find((p) => p.name === "deskPath");
    expect(deskPath?.positional).toBe(true);
    const tabs = generator.prompts.find((p) => p.name === "tabs");
    expect(tabs?.choices?.map((c) => c.value)).toEqual([
      "journeys",
      "language",
      "domain",
      "settings",
      "blocks",
      "frames",
      "studio",
      "types",
      "plan",
    ]);
  });

  it("refuses an empty product name", () => {
    const name = generator.prompts.find((p) => p.name === "name");
    expect(name?.validate?.("  ")).toBe("Product name is required");
    expect(name?.validate?.("Todo")).toBe(true);
  });

  it("starts every tab empty, with the words its skill declares", () => {
    const frames = files(answers({ tabs: ["frames"] })).get("desk/frames.html");
    const declared = JSON.parse(
      readFileSync(path.join(skills, "desk-draw-frames", "tab.json"), "utf-8"),
    );
    expect(frames).toContain("<dt>Skill</dt><dd><code>desk-draw-frames</code>");
    expect(frames).toContain("<dt>Sources</dt><dd>");
    const text = read(frames ?? "");
    expect(text).toContain(declared.purpose);
    expect(text).toContain(declared.empty.headline);
    expect(text).toContain(declared.empty.until);
    expect(text).toContain("<title>Adoption tracker · Frames</title>");
  });

  it.each([{}, { plain: true }, { local: true }])(
    "keeps reading order, ownership and links across delivery modes %j",
    (mode) => {
      const written = files(
        answers({
          ...mode,
          tabs: [
            "plan",
            "types",
            "domain",
            "frames",
            "language",
            "studio",
            "language",
          ],
        }),
      );
      const tabs = ["language", "domain", "frames", "studio", "types", "plan"];
      const home = written.get("desk/index.html") ?? "";
      expect(
        [...home.matchAll(/<tr><td><a href="([a-z]+).html"/g)].map((m) => m[1]),
      ).toEqual(tabs);
      for (const id of tabs) {
        const page = written.get("desk/" + id + ".html") ?? "";
        expect(page).toContain('<a href="index.html">');
        expect(page).not.toContain("data-desk-rules");
        expect(page).not.toContain("<%");
      }
      expect(written.get("desk/language.html")).toContain(
        "desk-model-language",
      );
      expect(written.get("desk/types.html")).toContain("desk-write-types");
      expect(written.get("desk/plan.html")).toContain("desk-plan-ladder");
      expect(written.has("desk/motion.html")).toBe(false);
      expect(written.has("desk/signage.html")).toBe(false);
    },
  );

  it("takes a numbered folder name as given", () => {
    const written = files(answers({ deskPath: "exhibits/03.desk" }));
    expect(written.has("exhibits/03.desk/index.html")).toBe(true);
  });

  it("escapes a product name that carries markup, in the pages and in the list", () => {
    const written = files(answers({ name: 'A <b> & "co"' }));
    expect(written.get("desk/index.html")).toContain(
      "<h1>A &lt;b&gt; &amp; &#34;co&#34;</h1>",
    );
    expect(listOf(written.get("desk/desk.js") ?? "").name).toBe('A <b> & "co"');
  });

  it("refuses to generate into an existing directory", () => {
    expect(() =>
      dryRunWith(
        generator.generate(answers()),
        new Map([["Exists", () => true]]),
      ),
    ).toThrow(/already exists/);
  });
});

describe("optional local components", () => {
  it("keeps fully specified invocations noninteractive", () => {
    expect(explicitAnswersComplete(generator.prompts, { ...answers() })).toBe(
      true,
    );
    expect(files(answers()).get("desk/index.html")).not.toContain("vendor/");
  });
  it("generates four files with explicit components and a shared SVG", () => {
    const written = files(answers({ tabs: [] }));
    expect([...written.keys()].sort()).toEqual([
      "desk/desk.css",
      "desk/desk.js",
      "desk/favicon.svg",
      "desk/index.html",
    ]);
    const html = written.get("desk/index.html");
    for (const part of [
      'rel="icon"',
      'src="favicon.svg"',
      'src="desk.js"',
      "<desk-menu",
      "<desk-breadcrumbs",
      "<desk-grid-toggle",
      "<desk-font-selector",
      "<desk-color-mode",
      "/src/desk.css",
      "/dist/reading.js",
      "cdn.jsdelivr.net",
    ])
      expect(html).toContain(part);
  });
  it("declares the selected pages once in rank order", () => {
    const written = files(answers());
    expect(written.get("desk/desk.js")).toContain(
      'menu.storageKey = "navigation:" + menu.base',
    );
    const items = listOf(written.get("desk/desk.js") ?? "").navigationItems;
    expect(items.map((i) => i.key)).toEqual([
      "info",
      "journeys",
      "domain",
      "studio",
    ]);
    for (const item of items)
      expect(written.get("desk/" + item.url)).toContain(
        "<dt>Status</dt><dd><strong>Empty</strong>",
      );
  });
  it("offers plain pages with working local navigation", () => {
    const written = files(answers({ plain: true }));
    expect(written.has("desk/desk.js")).toBe(false);
    for (const [name, html] of written)
      if (name.endsWith(".html")) {
        expect(html).toContain('href="journeys.html"');
        expect(html).not.toMatch(/<script|<desk-|https:/);
      }
  });
  it("pins local assets without vendoring and rejects conflicting modes", () => {
    const written = files(answers({ local: true }));
    expect(written.get("desk/index.html")).toContain(
      "node_modules/@canonical/lit-desk/dist/reading.js",
    );
    expect(written.get("desk/package.json")).toContain("@canonical/styles");
    expect(() => files(answers({ plain: true, local: true }))).toThrow(
      /either/,
    );
  });
});
describe("the desk's files", () => {
  it("styles every page as the starter does, byte for byte", () => {
    expect(readFileSync(path.join(templates, "desk.css"), "utf-8")).toBe(
      readFileSync(
        path.join(skills, "desk-assemble", "starter", "desk.css"),
        "utf-8",
      ),
    );
  });

  it("declares each tab as its skill's tab.json does", () => {
    const tabs = JSON.parse(
      readFileSync(path.join(templates, "tabs.json"), "utf-8"),
    ) as { skill: string }[];
    for (const { skill, ...tab } of tabs) {
      const { $schema: _schema, ...declared } = JSON.parse(
        readFileSync(path.join(skills, skill, "tab.json"), "utf-8"),
      );
      expect(tab, skill).toEqual(declared);
    }
    expect(tabs).toHaveLength(9);
  });
});
