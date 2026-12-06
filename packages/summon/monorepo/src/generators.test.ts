/**
 * Tests for @canonical/summon-monorepo generator (dry-run)
 */

import { existsSync, readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { dryRunWith, type Effect } from "@canonical/task";
import { describe, expect, it } from "vitest";
import { generator } from "./monorepo/index.js";
import { PRAGMA_CORE_CI } from "./shared/ciActions.js";

/** The root of this repository, where pragma-core's shared actions live. */
const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);

/** Provide a real ReadFile mock so templates render with actual content */
const realReadFile = new Map<string, (effect: Effect) => unknown>([
  ["ReadFile", (e) => readFileSync((e as { path: string }).path, "utf-8")],
]);

type FileEntry = { path: string; content: string };

const dryRun = (task: Parameters<typeof dryRunWith>[0]) =>
  dryRunWith(task, realReadFile);

const getFiles = (result: ReturnType<typeof dryRun>): FileEntry[] =>
  result.effects
    .filter(
      (
        e,
      ): e is Extract<(typeof result.effects)[number], { _tag: "WriteFile" }> =>
        e._tag === "WriteFile",
    )
    .map((e) => ({ path: e.path, content: e.content }));

const defaultAnswers = {
  name: "test-monorepo",
  description: "A test monorepo",
  license: "LGPL-3.0" as const,
  typescriptConfig: "@canonical/typescript-config",
  repository: "https://github.com/test/test-monorepo",
  bunVersion: "1.3.9",
  runInstall: false,
  initGit: false,
};

const getWorkflows = (): FileEntry[] =>
  getFiles(dryRun(generator.generate(defaultAnswers))).filter((f) =>
    f.path.startsWith("test-monorepo/.github/workflows/"),
  );

type SharedStep = {
  path: string;
  action: string;
  ref: string;
  with: string[];
};

/**
 * Every step of the generated workflows that calls a pragma-core shared
 * action, with the input names written under its `with:`.
 */
const sharedSteps = (): SharedStep[] =>
  getWorkflows().flatMap((workflow) => {
    const steps: SharedStep[] = [];
    const lines = workflow.content.split("\n");
    lines.forEach((line, index) => {
      const match =
        /^(\s+)(?:- )?uses: (canonical\/pragma-core\/ci\/actions\/([\w-]+)@.+)$/.exec(
          line,
        );
      if (!match) return;
      const indent =
        match[1].length + (line.trimStart().startsWith("- ") ? 2 : 0);
      const step: SharedStep = {
        path: workflow.path,
        action: match[3],
        ref: match[2],
        with: [],
      };
      let inWith = false;
      for (const next of lines.slice(index + 1)) {
        const nextIndent = next.length - next.trimStart().length;
        if (next.trim() === "" || next.trimStart().startsWith("#")) continue;
        if (nextIndent < indent || next.trimStart().startsWith("- ")) break;
        if (nextIndent === indent) {
          inWith = next.trim() === "with:";
          continue;
        }
        if (inWith && nextIndent === indent + 2) {
          step.with.push(next.trim().split(":")[0]);
        }
      }
      steps.push(step);
    });
    return steps;
  });

/** The input names a shared action in this tree declares. */
const actionInputs = (action: string): string[] => {
  const content = readFileSync(
    path.join(repoRoot, "ci/actions", action, "action.yml"),
    "utf-8",
  );
  const block = /^inputs:\n((?:(?: .*)?\n)*)/m.exec(content)?.[1] ?? "";
  return [...block.matchAll(/^ {2}([\w-]+):/gm)].map((m) => m[1]);
};

describe("monorepo generator", () => {
  describe("dry run", () => {
    it("generates all expected files", () => {
      const result = dryRun(generator.generate(defaultAnswers));

      const filePaths = getFiles(result).map((f) => f.path);

      // Root config files
      expect(filePaths).toContain("test-monorepo/package.json");
      expect(filePaths).toContain("test-monorepo/lerna.json");
      expect(filePaths).toContain("test-monorepo/nx.json");
      expect(filePaths).toContain("test-monorepo/tsconfig.json");
      expect(filePaths).toContain("test-monorepo/biome.json");
      expect(filePaths).toContain("test-monorepo/.gitignore");
      expect(filePaths).toContain("test-monorepo/README.md");
      expect(filePaths).toContain("test-monorepo/LICENSE");

      // Scripts
      expect(filePaths).toContain("test-monorepo/scripts/publish-status.ts");

      // GitHub workflows
      expect(filePaths).toContain(
        "test-monorepo/.github/workflows/verify.pull-request.yml",
      );
      expect(filePaths).toContain(
        "test-monorepo/.github/workflows/verify.main.yml",
      );
      expect(filePaths).toContain(
        "test-monorepo/.github/workflows/lint-title.pull-request.yml",
      );
      expect(filePaths).toContain("test-monorepo/.github/workflows/tag.yml");

      // Scripts and pins the shared actions require of the caller
      expect(filePaths).toContain("test-monorepo/.bun-version");
      expect(filePaths).toContain(
        "test-monorepo/scripts/check-workspace-ranges.ts",
      );

      // PR template
      expect(filePaths).toContain(
        "test-monorepo/.github/PULL_REQUEST_TEMPLATE.md",
      );
    });

    it("generates valid package.json with correct metadata", () => {
      const result = dryRun(generator.generate(defaultAnswers));

      const pkgFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/package.json",
      );
      expect(pkgFile).toBeDefined();

      const pkg = JSON.parse(pkgFile?.content ?? "");
      // The name is used as-is: appending a suffix turned the default
      // "my-monorepo" into "my-monorepo-monorepo".
      expect(pkg.name).toBe("test-monorepo");
      expect(pkg.private).toBe(true);
      expect(pkg.version).toBe("0.0.0");
      expect(pkg.description).toBe("A test monorepo");
      expect(pkg.license).toBe("LGPL-3.0");
      expect(pkg.repository.url).toBe("https://github.com/test/test-monorepo");
      expect(pkg.workspaces).toEqual(["packages/*"]);
      expect(pkg.scripts.build).toBe("lerna run build");
      expect(pkg.scripts["test:coverage"]).toBe("lerna run test:coverage");
      expect(pkg.scripts["publish:status"]).toBe(
        "bun scripts/publish-status.ts",
      );
      expect(pkg.devDependencies.lerna).toBeDefined();
      expect(pkg.devDependencies.nx).toBeDefined();
      expect(pkg.devDependencies["@vitest/coverage-v8"]).toBeDefined();
      // The root configs extend these packages, so the root manifest must
      // declare them (a fresh install previously could not resolve them),
      // and coverage-v8 needs its vitest peer alongside.
      expect(pkg.devDependencies.vitest).toBeDefined();
      expect(pkg.devDependencies["@biomejs/biome"]).toBeDefined();
      expect(pkg.devDependencies["@canonical/biome-config"]).toMatch(/^\^\d/);
      expect(pkg.devDependencies["@canonical/typescript-config"]).toMatch(
        /^\^\d/,
      );
      expect(pkg.devDependencies.typescript).toBeDefined();
    });

    it("generates lerna.json with fixed versioning", () => {
      const result = dryRun(generator.generate(defaultAnswers));

      const lernaFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/lerna.json",
      );
      expect(lernaFile).toBeDefined();

      const lerna = JSON.parse(lernaFile?.content ?? "");
      expect(lerna.version).toBe("0.0.1");
    });

    it("generates tsconfig extending the chosen config", () => {
      const result = dryRun(generator.generate(defaultAnswers));

      const tsconfigFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/tsconfig.json",
      );
      expect(tsconfigFile).toBeDefined();

      const tsconfig = JSON.parse(tsconfigFile?.content ?? "");
      expect(tsconfig.extends).toBe("@canonical/typescript-config");
    });

    it("generates tsconfig with lit config when selected", () => {
      const result = dryRun(
        generator.generate({
          ...defaultAnswers,
          typescriptConfig: "@canonical/typescript-config-lit",
        }),
      );

      const tsconfigFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/tsconfig.json",
      );
      const tsconfig = JSON.parse(tsconfigFile?.content ?? "");
      expect(tsconfig.extends).toBe("@canonical/typescript-config-lit");
    });

    it("generates biome.json extending @canonical/biome-config", () => {
      const result = dryRun(generator.generate(defaultAnswers));

      const biomeFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/biome.json",
      );
      expect(biomeFile).toBeDefined();

      const biome = JSON.parse(biomeFile?.content ?? "");
      expect(biome.extends).toEqual(["@canonical/biome-config"]);
    });

    it("generates tag.yml publishing via OIDC trusted publishing", () => {
      const result = dryRun(generator.generate(defaultAnswers));

      const tagFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/.github/workflows/tag.yml",
      );
      expect(tagFile).toBeDefined();
      // The old pattern set NPM_AUTH_TOKEN step-scoped on setup-node — a
      // variable setup-node never reads (it reads NODE_AUTH_TOKEN), scoped to
      // a step the publish never runs in. OIDC needs neither secret.
      expect(tagFile?.content).toContain("id-token: write");
      expect(tagFile?.content).not.toContain("NPM_AUTH_TOKEN");
    });

    it("keeps the title types in step with the label action's", () => {
      // The title check decides which titles are legal; pragma-core's
      // apply-type-label decides which labels are managed. Nothing but this
      // assertion stops the two lists drifting apart.
      const workflow = getFiles(
        dryRun(generator.generate(defaultAnswers)),
      ).find(
        (f) =>
          f.path ===
          "test-monorepo/.github/workflows/lint-title.pull-request.yml",
      );
      expect(workflow).toBeDefined();
      const action = readFileSync(
        path.join(repoRoot, "ci/actions/apply-type-label/apply-type-label.cjs"),
        "utf-8",
      );

      const declared =
        /types: \|\n((?:\s+\w+\n)+)/
          .exec(workflow?.content ?? "")?.[1]
          ?.split("\n")
          .map((line) => line.trim())
          .filter(Boolean) ?? [];
      const managed = JSON.parse(
        /const TYPES = (\[[^\]]*\]);/.exec(action)?.[1] ?? "[]",
      );

      expect(declared).toEqual(managed);
      expect(declared.length).toBeGreaterThan(0);
    });

    it("copies no CI action into the generated repository", () => {
      const filePaths = getFiles(
        dryRun(generator.generate(defaultAnswers)),
      ).map((f) => f.path);
      expect(
        filePaths.filter((p) => p.startsWith("test-monorepo/.github/actions/")),
      ).toEqual([]);
    });

    it("pins every action by full commit SHA with its tag beside it", () => {
      for (const workflow of getWorkflows()) {
        const uses = [...workflow.content.matchAll(/uses: (.+)/g)].map(
          (m) => m[1],
        );
        expect(uses.length).toBeGreaterThan(0);
        for (const ref of uses) {
          expect(ref, `${workflow.path}: ${ref}`).toMatch(
            /^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v[\w.-]+$/,
          );
        }
      }
    });

    it("pins every shared action to the one pragma-core commit, at a path that exists", () => {
      const shared = sharedSteps();
      expect(shared.length).toBeGreaterThan(0);
      for (const step of shared) {
        expect(step.ref).toBe(
          `canonical/pragma-core/ci/actions/${step.action}@${PRAGMA_CORE_CI.sha} # ${PRAGMA_CORE_CI.tag}`,
        );
        expect(
          existsSync(
            path.join(repoRoot, "ci/actions", step.action, "action.yml"),
          ),
          step.action,
        ).toBe(true);
      }
    });

    it("writes every input of every shared action in the caller", () => {
      // A shared action's inputs are all required and have no defaults, so a
      // caller that omits one fails on the runner, in a repository nobody has
      // generated yet. The inputs are read from the actions in this tree.
      for (const step of sharedSteps()) {
        const inputs = actionInputs(step.action);
        expect(step.with.sort(), `${step.path}: ${step.action}`).toEqual(
          inputs.sort(),
        );
      }
    });

    it("grants no permission by default and keeps no checkout credentials but the release push's", () => {
      for (const workflow of getWorkflows()) {
        expect(workflow.content, workflow.path).toMatch(/^permissions: \{\}$/m);
        const checkouts = workflow.content.match(/uses: actions\/checkout@/g);
        const withoutCredentials = workflow.content.match(
          /persist-credentials: false/g,
        );
        const pushes = workflow.path.endsWith("/tag.yml") ? 1 : 0;
        expect(withoutCredentials?.length ?? 0, workflow.path).toBe(
          (checkouts?.length ?? 0) - pushes,
        );
      }
      const tag = getWorkflows().find((f) => f.path.endsWith("/tag.yml"));
      expect(tag?.content.match(/persist-credentials: true/g)).toHaveLength(1);
    });

    it("emits the guard bump-versions runs, identical to this repository's", () => {
      // bump-versions runs the caller's `check:ranges` (with `--fix` first)
      // and `check:fix` package scripts, so both must exist.
      const files = getFiles(dryRun(generator.generate(defaultAnswers)));
      const pkg = JSON.parse(
        files.find((f) => f.path === "test-monorepo/package.json")?.content ??
          "",
      );
      expect(pkg.scripts["check:ranges"]).toBe(
        "bun scripts/check-workspace-ranges.ts",
      );
      expect(pkg.scripts["check:fix"]).toBeDefined();
      const guard = files.find(
        (f) => f.path === "test-monorepo/scripts/check-workspace-ranges.ts",
      );
      expect(guard?.content).toBe(
        readFileSync(
          path.join(repoRoot, "scripts/check-workspace-ranges.ts"),
          "utf-8",
        ),
      );
    });

    it("extends the shared Renovate preset, which groups the pragma-core pins", () => {
      const renovate = getFiles(
        dryRun(generator.generate(defaultAnswers)),
      ).find((f) => f.path === "test-monorepo/renovate.json");
      expect(JSON.parse(renovate?.content ?? "").extends).toEqual([
        "github>canonical/pragma-core//configs/renovate/default.json",
      ]);
    });

    it("canonicalizes a noncanonical repository URL in the metadata", () => {
      // Validation accepts trailing "/" and ".git"; emitting them verbatim
      // produced ".../repo//issues" and ".../repo.git#readme".
      const result = dryRun(
        generator.generate({
          ...defaultAnswers,
          repository: " https://github.com/test/test-monorepo.git ",
        }),
      );

      const pkgFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/package.json",
      );
      const pkg = JSON.parse(pkgFile?.content ?? "");
      expect(pkg.repository.url).toBe("https://github.com/test/test-monorepo");
      expect(pkg.bugs.url).toBe("https://github.com/test/test-monorepo/issues");
      expect(pkg.homepage).toBe("https://github.com/test/test-monorepo#readme");
    });

    it("omits repository metadata when no repository was given", () => {
      const result = dryRun(
        generator.generate({ ...defaultAnswers, repository: "" }),
      );

      const pkgFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/package.json",
      );
      const pkg = JSON.parse(pkgFile?.content ?? "");
      // Previously this emitted "url": "", "bugs": {"url": "/issues"},
      // "homepage": "#readme" — malformed metadata.
      expect(pkg.repository).toBeUndefined();
      expect(pkg.bugs).toBeUndefined();
      expect(pkg.homepage).toBeUndefined();
    });

    it("pins the Bun version once, in .bun-version", () => {
      const result = dryRun(generator.generate(defaultAnswers));

      const bunVersionFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/.bun-version",
      );
      expect(bunVersionFile?.content.trim()).toBe("1.3.9");
    });

    it("generates GPL-3.0 license when selected", () => {
      const result = dryRun(
        generator.generate({
          ...defaultAnswers,
          license: "GPL-3.0",
        }),
      );

      const licenseFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/LICENSE",
      );
      expect(licenseFile).toBeDefined();
      expect(licenseFile?.content).toContain("GNU GENERAL PUBLIC LICENSE");
    });

    it("generates LGPL-3.0 license by default", () => {
      const result = dryRun(generator.generate(defaultAnswers));

      const licenseFile = getFiles(result).find(
        (f) => f.path === "test-monorepo/LICENSE",
      );
      expect(licenseFile).toBeDefined();
      expect(licenseFile?.content).toContain(
        "GNU LESSER GENERAL PUBLIC LICENSE",
      );
    });

    it("does not generate any package directories", () => {
      const result = dryRun(generator.generate(defaultAnswers));

      const filePaths = getFiles(result).map((f) => f.path);
      const packageFiles = filePaths.filter(
        (p: string) =>
          p.startsWith("test-monorepo/packages/") && !p.endsWith("/"),
      );
      expect(packageFiles).toHaveLength(0);
    });
  });
});
