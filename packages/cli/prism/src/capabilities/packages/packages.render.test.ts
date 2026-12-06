import { describe, expect, it } from "vitest";
import { initFormatters, packagesFormatters } from "./packages.render.js";
import type { PackagesData } from "./types.js";

const data: PackagesData = {
  lockPath: "/p/prism.lock",
  scope: "project",
  changes: [
    { name: "new", to: "1.0.0" },
    { name: "gone", from: "abc" },
    { name: "moved", from: "1.0.0", to: "1.1.0" },
  ],
  contentHash: "a".repeat(64),
  reused: false,
  packs: [],
};

describe("package command output", () => {
  const formatters = packagesFormatters("add");

  it("says what moved, where the lock is, and what was built", () => {
    expect(formatters.plain(data)).toBe(
      [
        "added new @ 1.0.0.",
        "removed gone.",
        "moved moved 1.0.0 → 1.1.0.",
        "Lock: /p/prism.lock",
        `Built pack ${"a".repeat(12)} from 0 package(s).`,
      ].join("\n"),
    );
    expect(
      formatters.plain({ ...data, changes: [], contentHash: "", reused: true }),
    ).toBe("No pin changed.\nLock: /p/prism.lock\nNothing built yet.");
    expect(formatters.llm(data)).toContain(
      "# add\n- Lock (project): /p/prism.lock",
    );
    expect(JSON.parse(formatters.json(data))).toEqual(data);
  });

  it("lists what init created", () => {
    const init = {
      dir: "/p/terms",
      name: "terms",
      created: ["prism.json", "data/"],
    };
    expect(initFormatters.plain(init)).toBe(
      "Created the package terms in /p/terms:\n  prism.json\n  data/",
    );
    expect(initFormatters.llm(init)).toContain("- Package: terms");
    expect(JSON.parse(initFormatters.json(init))).toEqual(init);
  });
});
