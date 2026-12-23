import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { dryRunWith } from "@canonical/task";
import { describe, expect, it } from "vitest";
import { type ContextAnswers, generator } from "./index.js";

const answers: ContextAnswers = {
  contextPath: "transit",
  name: "Transit & Rail",
  topic: "Route [planning]",
};
function preview(overrides: Partial<ContextAnswers> = {}, exists = false) {
  return dryRunWith(
    generator.generate({ ...answers, ...overrides }),
    new Map([["Exists", () => exists]]),
  ).effects;
}
describe("context generator", () => {
  it.each([{}, { local: true }, { plain: true }])(
    "keeps collaboration and preview guidance in the README alone for %j",
    (mode) => {
      const files = preview(mode).filter(
        (action) => action._tag === "WriteFile",
      );
      expect(files.some((file) => file.path.endsWith("/AGENTS.md"))).toBe(
        false,
      );
      const readme = files.find((file) => file.path === "transit/README.md");
      expect(readme?.content).toContain("Use the existing checkout and branch");
      expect(readme?.content).toContain("directly to `main`");
      expect(readme?.content).toContain("coordinate with them first");
      expect(readme?.content).toContain("desk-context");
      expect(readme?.content).toContain("directly from disk");
      expect(readme?.content).toContain("node tools/serve.mjs");
    },
  );

  it("uses one installation for nested pages and native links in plain mode", () => {
    const file = (mode: Partial<ContextAnswers>, target: string) => {
      const match = preview(mode).find(
        (e) => e._tag === "WriteFile" && e.path.endsWith(target),
      );
      if (match?._tag !== "WriteFile") throw Error("Missing " + target);
      return match.content;
    };
    expect(file({ local: true }, "studio.html")).toContain(
      "../../../../desks/node_modules/@canonical/lit-desk/dist/reading.js",
    );
    for (const mode of [{}, { local: true }]) {
      expect(file(mode, "studio.html")).toContain(
        'href="../../../../desks/index.html"',
      );
      expect(file(mode, "desks/index.html")).toContain('href="plans.html"');
    }
    const plain = file({ plain: true }, "studio.html");
    expect(plain).toContain('href="../../../../desks/index.html"');
    expect(plain).not.toContain("<script");
    expect(file({}, "desks/desk.js")).toContain(
      "../topics/001.route-planning/exhibits/01.desk/favicon.svg",
    );
    expect(() => preview({ plain: true, local: true })).toThrow(/either/);
  });
  it("uses the shared delivery model and reserves installation for opt-in", () => {
    const effects = preview();
    const files = new Map<string, string>();
    for (const action of effects) {
      if (action._tag === "WriteFile") files.set(action.path, action.content);
    }
    expect(effects.filter((e) => e._tag === "Exec")).toEqual([]);
    expect(files.get("transit/desks/index.html")).toContain("cdn.jsdelivr.net");
    expect(
      preview({ local: true }).some(
        (e) =>
          e._tag === "WriteFile" && e.path === "transit/desks/package.json",
      ),
    ).toBe(true);
    expect(files.get("transit/desks/index.html")).toContain(
      "Transit &amp; Rail",
    );
    const desk = "transit/topics/001.route-planning/exhibits/01.desk/";
    for (const file of ["index.html", "studio.html", "plan.html"]) {
      expect(files.get(desk + file)).toContain("desk.js");
    }
  });
  it("refuses overwrites and invalid input", () => {
    expect(() => preview({}, true)).toThrow(/already exists/);
    expect(() => preview({ contextPath: "../outside" })).toThrow(/relative/);
    expect(() => preview({ topic: "  " })).toThrow(/non-empty/);
  });
  it("validates a fresh checkout and reports missing links without replacing hand edits", () => {
    const temp = mkdtempSync(join(tmpdir(), "summon-context-"));
    try {
      for (const action of preview()) {
        if (action._tag !== "WriteFile") continue;
        const file = join(temp, action.path);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, action.content);
      }
      const cwd = join(temp, "transit");
      const run = (mode: string) =>
        spawnSync(process.execPath, ["tools/context.mjs", mode], {
          cwd,
          encoding: "utf8",
        });
      const clean = run("check");
      expect(clean.status, clean.stderr).toBe(0);
      const home = join(cwd, "desks/index.html");
      writeFileSync(home, "<!-- curated -->\n", { flag: "a" });
      const next = join(cwd, "topics/002.search");
      mkdirSync(next);
      writeFileSync(join(next, "README.md"), "# Search\n");
      expect(run("check").stderr).toContain("Stale INDEX");
      expect(run("index").status).toBe(0);
      expect(readFileSync(home, "utf8")).toContain("curated");
      expect(run("check").status).toBe(0);
      writeFileSync(home, '<a href="missing.html">Broken</a>', { flag: "a" });
      expect(run("check").stderr).toContain("Missing desks/missing.html");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
