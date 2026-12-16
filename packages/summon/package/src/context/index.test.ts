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
import { PRAGMA_WEB_VERSION } from "../shared/index.js";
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
  it("keeps every page local and reserves installation for opt-in", () => {
    const effects = preview();
    const files = new Map<string, string>();
    for (const action of effects) {
      if (action._tag === "WriteFile") files.set(action.path, action.content);
    }
    expect(effects.filter((e) => e._tag === "Exec")).toEqual([]);
    expect(
      preview({ install: true }).filter((e) => e._tag === "Exec"),
    ).toHaveLength(1);
    expect(
      [...files.keys()].some((p) =>
        /\/(vendor|runtime|node_modules)\//.test(p),
      ),
    ).toBe(false);
    expect(
      JSON.parse(files.get("transit/desks/package.json") ?? "{}").dependencies[
        "@canonical/lit-desk"
      ],
    ).toBe(PRAGMA_WEB_VERSION);
    expect(files.get("transit/desks/index.html")).toContain(
      "Transit &amp; Rail",
    );
    const desk = "transit/topics/001.route-planning/exhibits/01.desk/";
    for (const file of ["index.html", "studio.html", "ladder.html"]) {
      expect(files.get(desk + file)).toContain("../../../../desks/shell.js");
      expect(files.get("transit/desks/pages.html")).toContain(file);
    }
  });
  it("refuses overwrites and invalid input", () => {
    expect(() => preview({}, true)).toThrow(/already exists/);
    expect(() => preview({ contextPath: "../outside" })).toThrow(/relative/);
    expect(() => preview({ topic: "  " })).toThrow(/non-empty/);
  });
  it("validates a fresh checkout and reports unlisted exhibits without replacing hand edits", () => {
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
      writeFileSync(join(next, "prototype.html"), "<h1>Search</h1>");
      expect(run("check").stderr).toContain("missing from All pages");
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });
});
