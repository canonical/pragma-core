/**
 * Tests for the desk generator (dry-run)
 */

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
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

/** The list at the top of a desk.js: plain JSON between `window.desk =` and the closing `};`. */
const LIST = /^window\.desk = (\{[\s\S]*?\n\});$/m;
const listOf = (script: string) =>
  JSON.parse(LIST.exec(script)?.[1] ?? "{}") as {
    name: string;
    tabs: { id: string; file: string; skill?: string }[];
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
      "withComponents",
    ]);
    const deskPath = generator.prompts.find((p) => p.name === "deskPath");
    expect(deskPath?.positional).toBe(true);
    const tabs = generator.prompts.find((p) => p.name === "tabs");
    expect(tabs?.choices?.map((c) => c.value)).toEqual([
      "journeys",
      "domain",
      "settings",
      "blocks",
      "frames",
      "motion",
      "signage",
      "ladder",
      "studio",
    ]);
  });

  it("refuses an empty product name", () => {
    const name = generator.prompts.find((p) => p.name === "name");
    expect(name?.validate?.("  ")).toBe("Product name is required");
    expect(name?.validate?.("Idioma")).toBe(true);
  });

  it("writes plain files only, and runs nothing", () => {
    const written = files(answers());
    expect([...written.keys()].sort()).toEqual([
      "desk/README.md",
      "desk/desk.css",
      "desk/desk.js",
      "desk/domain.html",
      "desk/index.html",
      "desk/journeys.html",
      "desk/studio.html",
    ]);
    const { effects } = dryRunWith(
      generator.generate(answers()),
      new Map([["Exists", () => false]]),
    );
    expect(effects.filter((e) => e._tag === "Exec")).toEqual([]);
  });

  it("lists Info first and the chosen tabs in the order their ranks give", () => {
    const list = listOf(files(answers()).get("desk/desk.js") ?? "");
    expect(list.name).toBe("Adoption tracker");
    expect(list.tabs.map((tab) => [tab.id, tab.skill])).toEqual([
      ["info", undefined],
      ["journeys", "desk-map-journeys"],
      ["domain", "desk-model-domains"],
      ["studio", "desk-run-studio"],
    ]);
    expect(list.archive).toEqual([]);
  });

  it("gives every tab in the list a page that draws the tabs and names itself", () => {
    const written = files(
      answers({
        tabs: [
          "journeys",
          "domain",
          "settings",
          "blocks",
          "frames",
          "motion",
          "signage",
          "ladder",
          "studio",
        ],
      }),
    );
    for (const tab of listOf(written.get("desk/desk.js") ?? "").tabs) {
      const html = written.get(`desk/${tab.file}`) ?? "";
      expect(html, tab.file).toContain(
        '<nav class="desk-nav" aria-label="Tabs" data-desk-nav></nav>\n<script src="desk.js"></script>',
      );
      expect(html, tab.file).toContain(
        `<header data-desk-tab="${tab.id}" data-desk-state="empty"`,
      );
    }
  });

  it("starts every tab empty, with the words its skill declares", () => {
    const frames = files(answers({ tabs: ["frames"] })).get("desk/frames.html");
    const declared = JSON.parse(
      readFileSync(path.join(skills, "desk-draw-frames", "tab.json"), "utf-8"),
    );
    expect(frames).toContain('data-desk-skill="desk-draw-frames"');
    const text = read(frames ?? "");
    expect(text).toContain(declared.purpose);
    expect(text).toContain(declared.empty.headline);
    expect(text).toContain(declared.empty.until);
    expect(text).toContain("<title>Adoption tracker · Frames</title>");
  });

  it("names the product in Info and the README, and lists every tab with what it is for", () => {
    const written = files(answers());
    const index = written.get("desk/index.html") ?? "";
    expect(index).toContain("<h1>Adoption tracker</h1>");
    expect(index).toContain('<a href="journeys.html">Journeys</a>');
    expect(index).toContain('<a href="studio.html">Studio</a>');
    expect(written.get("desk/README.md")).toContain(
      "---\ntitle: Adoption tracker desk\n---",
    );
  });

  it("explains in the README how to work on the desk, and every skill that fills a tab", () => {
    const readme = files(answers({ tabs: ["journeys"] })).get("desk/README.md");
    expect(readme).toContain(
      "Open `index.html` in a browser, straight from disk.",
    );
    expect(readme).toContain("Add it to the list at the top of `desk.js`");
    for (const skill of [
      "desk-map-journeys",
      "desk-model-domains",
      "desk-model-settings",
      "desk-map-blocks",
      "desk-draw-frames",
      "desk-animate-frames",
      "desk-design-signage",
      "desk-plan-ladder",
      "desk-run-studio",
      "desk-assemble",
    ]) {
      expect(readme).toContain(`| \`${skill}\` |`);
    }
    // Markdown, not HTML: words are written as they are.
    expect(readme).toContain("The product's views drawn in real HTML");
  });

  it("starts the studio with its proposed rules, which the page then owns", () => {
    const written = files(answers());
    const studio = written.get("desk/studio.html") ?? "";
    expect(studio).toContain("<h2>The rules of this tab</h2>");
    expect(read(studio)).toContain(
      "A closed or replaced round is never redrawn.",
    );
    expect(written.get("desk/journeys.html")).not.toContain("data-desk-rules");
  });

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
  it("keeps a fully specified legacy invocation noninteractive", () => {
    expect(explicitAnswersComplete(generator.prompts, { ...answers() })).toBe(
      true,
    );
    expect(files(answers()).get("desk/index.html")).not.toContain("vendor/");
  });
  it("requires a complete local bundle and carries it verbatim to every desk", () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "summon-desk-"));
    try {
      const dist = path.join(cwd, "node_modules/@canonical/lit-desk/dist");
      mkdirSync(dist, { recursive: true });
      const run = () =>
        dryRun(generator.generate(answers({ withComponents: true }), cwd));
      writeFileSync(
        path.join(dist, "../package.json"),
        JSON.stringify({
          name: "@canonical/lit-desk",
          exports: { "./desk.css": "./dist/desk.css" },
        }),
      );
      writeFileSync(path.join(dist, "desk.css"), "/* CSS */");
      expect(run).toThrow(/Install or link/);
      writeFileSync(path.join(dist, "desk.js"), "// JS");
      writeFileSync(path.join(dist, "NOTICE.txt"), "Notice");
      const writes = run().effects.filter(
        (e): e is WriteFile => e._tag === "WriteFile",
      );
      const copied = writes.filter((e) => e.path.startsWith("desk/vendor/"));
      expect(copied.map((e) => e.content)).toEqual([
        "// JS",
        "/* CSS */",
        "Notice",
      ]);
      for (const effect of copied)
        expect(effect).toHaveProperty("verbatim", true);
      for (const page of writes.filter((e) => e.path.endsWith(".html"))) {
        expect(page.content).toContain('href="vendor/desk.css"');
        expect(page.content).toContain('defer src="vendor/desk.js"');
      }
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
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

  it("draws the tabs with the starter's desk.js, only its list replaced", () => {
    const starter = readFileSync(
      path.join(skills, "desk-assemble", "starter", "desk.js"),
      "utf-8",
    );
    expect(readFileSync(path.join(templates, "desk.js"), "utf-8")).toBe(
      starter,
    );
    const written = files(answers()).get("desk/desk.js") ?? "";
    expect(written.replace(LIST, "")).toBe(starter.replace(LIST, ""));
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
