import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = fileURLToPath(new URL("../skills/", import.meta.url));
const folders = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const read = (folder: string, file = "SKILL.md"): string =>
  readFileSync(join(root, folder, file), "utf-8");
const frontmatter = (text: string): Record<string, string> =>
  Object.fromEntries(
    (text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? "")
      .split("\n")
      .map((line) => [
        line.slice(0, line.indexOf(":")),
        line.slice(line.indexOf(":") + 1).trim(),
      ]),
  );

/** The tabs a desk knows, in the order they land, and the skill that fills each. */
const TABS: [id: string, rank: number, skill: string][] = [
  ["info", 10, "desk-assemble"],
  ["journeys", 20, "desk-map-journeys"],
  ["domain", 30, "desk-model-domains"],
  ["settings", 35, "desk-model-settings"],
  ["blocks", 38, "desk-map-blocks"],
  ["frames", 40, "desk-draw-frames"],
  ["motion", 50, "desk-animate-frames"],
  ["signage", 60, "desk-design-signage"],
  ["ladder", 80, "desk-plan-ladder"],
  ["studio", 90, "desk-run-studio"],
];
const FILLED = TABS.filter(([id]) => id !== "info");

describe("the skills this package ships", () => {
  it("ships the tab skills and the collection skill", () => {
    expect(folders.sort()).toEqual(
      ["desk-context", ...new Set(TABS.map(([, , skill]) => skill))].sort(),
    );
  });

  it.each(folders)(
    "%s names itself as its folder, and says what it is for",
    (folder) => {
      const { name, description, ...others } = frontmatter(read(folder));
      expect(name).toBe(folder);
      expect(description?.length).toBeGreaterThan(40);
      expect(others).toEqual({});
    },
  );

  it.each(folders)("%s refers only to skills that exist", (folder) => {
    const here = new Set(folders);
    // Skills of the design-system package, which this package's skills hand over to.
    const elsewhere = new Set(["specify-component", "specify-pattern"]);
    const named = Array.from(
      read(folder).matchAll(/`([a-z]+(?:-[a-z0-9]+)+)`/g),
      (match) => match[1] as string,
    ).filter((word) =>
      /^(desk-(map|model|draw|run|animate|design|assemble|context|plan)|specify-)/.test(
        word,
      ),
    );
    for (const skill of named) {
      // `design-motion-frames` is the skill the player's own package ships.
      if (skill === "design-motion-frames") continue;
      expect(here.has(skill) || elsewhere.has(skill), skill).toBe(true);
    }
  });

  it.each(folders)(
    "%s ships every file it tells its reader to start from",
    (folder) => {
      const files = Array.from(
        read(folder).matchAll(/`([\w.-]+\.(?:example\.html|schema\.json))`/g),
        (match) => match[1] as string,
      );
      for (const file of new Set(files)) {
        const owner = folders.find((one) => existsSync(join(root, one, file)));
        expect(owner, `${file}, named in ${folder}`).toBeDefined();
      }
    },
  );
});

describe("the desk", () => {
  const skill = read("desk-assemble");
  const deskSchema = JSON.parse(read("desk-assemble", "desk.schema.json"));
  const tabSchema = JSON.parse(read("desk-assemble", "tab.schema.json"));
  const starter = join(root, "desk-assemble", "starter");
  const page = (file: string): string =>
    readFileSync(join(starter, file), "utf-8");
  /** The list at the top of a desk.js: plain JSON between `const desk =` and the closing `};`. */
  const listOf = (script: string) =>
    JSON.parse(/^const desk = (\{[\s\S]*?\n\});$/m.exec(script)?.[1] ?? "{}");

  it.each(FILLED)(
    "%s is declared by its skill's tab.json, with the rank the desk's table gives it",
    (id, rank, made) => {
      const tab = JSON.parse(read(made, "tab.json"));
      for (const key of tabSchema.required) expect(tab).toHaveProperty(key);
      for (const key of Object.keys(tab)) {
        expect(Object.keys(tabSchema.properties)).toContain(key);
      }
      expect([tab.id, tab.rank, tab.file]).toEqual([id, rank, `${id}.html`]);
      expect(tabSchema.properties.kind.enum).toContain(tab.kind);
      expect(tab.purpose.length).toBeGreaterThan(40);
      const row = new RegExp(`\\| ${rank} \\| [^|]+ \\| \`${made}\` \\|`);
      expect(skill).toMatch(row);
    },
  );

  it.each(FILLED)(
    "is how the skill of %s finds a desk and adds its tab",
    (_id, _rank, made) => {
      expect(read(made)).toContain("`desk.js` declares `navigationItems`");
      expect(read(made)).toContain("`tab.json`");
      expect(read(made)).toContain("Nothing needs building.");
    },
  );

  it("allows nested desk links and opt-in presentation in the manifest", () => {
    expect(deskSchema.properties.presentation.enum).toEqual([
      "plain",
      "groups",
      "ids",
      "both",
    ]);
    expect(deskSchema.properties.home.type).toBe("string");
    const item = deskSchema.$defs.menuItem;
    expect(item.properties.items.items.$ref).toBe("#/$defs/menuItem");
    expect(deskSchema.properties.navigationItems.items.$ref).toBe(
      "#/$defs/menuItem",
    );
    expect(item.properties.mode.enum).toEqual(["tree", "drill"]);
    expect(item.properties.icon.type).toBe("string");
  });

  it("starts from a list of tabs the schema describes, with Info first", () => {
    const manifest = listOf(page("desk.js"));
    for (const key of Object.keys(manifest)) {
      expect(Object.keys(deskSchema.properties)).toContain(key);
    }
    expect(manifest.navigationItems.at(0)).toMatchObject({
      key: "info",
      url: "index.html",
    });
    for (const tab of manifest.navigationItems) {
      expect(tab.url).toMatch(/\.html$/);
    }
  });

  it("starts with a page for every tab in the list, each drawing its tabs and naming itself", () => {
    for (const tab of listOf(page("desk.js")).navigationItems) {
      const html = page(tab.url);
      expect(html, tab.url).toContain('<desk-menu id="navigation" searchable>');
      expect(html).toMatch(/<header>\s*<hgroup>\s*<h1>/);
      expect(html).toMatch(
        /<dt>Status<\/dt><dd><strong>(Empty|Draft|Settled)<\/strong>/,
      );
    }
  });

  it("starts with an icon drawn as SVG, which desk.js gives to every page", () => {
    const icon = page("favicon.svg");
    expect(icon).toMatch(
      /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 (\d+) \1">/,
    );
    expect(icon).toContain("<title>Adoption tracker</title>");
    expect(icon).toContain("@media (prefers-color-scheme: dark)");
    expect(icon).not.toMatch(/<image|<text|<script|href=|url\(/);
    expect(page("index.html")).toContain('rel="icon" href="favicon.svg"');
    expect(skill).toContain("### The icon");
    expect(skill).toContain("Draw `favicon.svg` for this product or topic");
  });

  it("starts a skill's empty tab with the words its tab.json declares", () => {
    const tab = JSON.parse(read("desk-map-journeys", "tab.json"));
    const text = page(tab.file).replace(/<[^>]+>/g, "");
    expect(text).toContain(tab.purpose);
    expect(text).toContain(tab.empty.headline);
    expect(text).toContain(tab.empty.until);
    expect(page(tab.file)).toContain(
      "<dt>Skill</dt><dd><code>desk-map-journeys</code>",
    );
  });
});
