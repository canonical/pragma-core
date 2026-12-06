/**
 * Coherence of the WHOLE emitted application, per combination of answers.
 *
 * `renderedOutput.test.ts` checks each template on its own. This file renders
 * exactly the files the generator writes for an answer set and checks them
 * against each other: every import resolves to a written file or a declared
 * dependency, every message key the code uses is in all three catalogs and
 * every catalog key is used, and every component the `#lib` barrel exports
 * is used by the application. A file left behind by a flag, or a flag that
 * removes a file something still imports, fails here.
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { builtinModules } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderString, withHelpers } from "@canonical/summon-core";
import { dryRun } from "@canonical/task";
import { describe, expect, it } from "vitest";
import { checkWithBiome } from "../../testing/formatWithBiome.js";
import { generator } from "./index.js";
import scaffoldedDomains from "./scaffoldedDomains.js";
import { textHelpers } from "./textHelpers.js";

const templatesDir = fileURLToPath(new URL("./templates", import.meta.url));

/** A bun workspace whose globs cover `apps/*`, for the in-workspace runs. */
const workspace = mkdtempSync(path.join(tmpdir(), "summon-emitted-ws-"));
writeFileSync(
  path.join(workspace, "package.json"),
  JSON.stringify({ name: "ws", workspaces: ["apps/*"] }),
);
mkdirSync(path.join(workspace, "apps"));

interface Combo {
  readonly forms: boolean;
  readonly appShell: boolean;
  readonly intl: boolean;
  readonly relay: boolean;
  readonly spa: boolean;
  readonly demo: boolean;
  readonly server: "bun" | "express";
  readonly standalone: boolean;
}

const BOTH = [false, true];

/** Every answer combination, and both sides of `standalone`. */
const combos: readonly Combo[] = BOTH.flatMap((forms) =>
  BOTH.flatMap((appShell) =>
    BOTH.flatMap((intl) =>
      BOTH.flatMap((relay) =>
        BOTH.flatMap((demo) =>
          BOTH.flatMap((spa) =>
            (spa ? (["bun"] as const) : (["bun", "express"] as const)).map(
              (server) => ({
                forms,
                appShell,
                intl,
                relay,
                demo,
                spa,
                server,
                // Alternated rather than doubled: it gates only the patches
                // and one README paragraph, so half the runs each suffice.
                standalone: (forms !== appShell) !== (intl !== relay),
              }),
            ),
          ),
        ),
      ),
    ),
  ),
);

const label = (c: Combo) =>
  `${c.spa ? "spa" : `ssr on ${c.server}`}${c.forms ? " +forms" : ""}${c.appShell ? " +app-shell" : ""}${c.intl ? " +intl" : ""}${c.relay ? " +relay" : ""}${c.demo ? " +demo" : ""}${c.standalone ? "" : " in a workspace"}`;

/** Path (relative to the app) → content of every text file written. */
function emit(combo: Combo): Map<string, string> {
  // Inside a workspace the generator leaves out the patches.
  const appPath = combo.standalone
    ? "my-app"
    : path.join(workspace, "apps", "my-app");
  const paths = dryRun(
    generator.generate({
      appPath,
      forms: combo.forms,
      appShell: combo.appShell,
      intl: combo.intl,
      relay: combo.relay,
      demo: combo.demo,
      rendering: combo.spa ? "spa" : "ssr",
      server: combo.server,
      runInstall: false,
    }),
  ).effects.flatMap((effect) =>
    effect._tag === "WriteFile"
      ? [path.relative(appPath, (effect as { path: string }).path)]
      : [],
  );
  const vars = withHelpers({
    name: "my-app",
    ...combo,
    domains: scaffoldedDomains(combo),
    pragmaVersion: "^0.0.0-test",
    pragmaWebVersion: "^0.0.0-web-test",
    ...textHelpers(combo.intl),
  });
  const files = new Map<string, string>();
  for (const rel of paths) {
    const stored = rel === ".gitignore" ? "gitignore" : rel;
    const ejs = path.join(templatesDir, `${stored}.ejs`);
    files.set(
      rel,
      existsSync(ejs)
        ? renderString(readFileSync(ejs, "utf8"), vars)
        : readFileSync(path.join(templatesDir, stored), "utf8"),
    );
  }
  return files;
}

const SOURCE = /\.(ts|tsx)$/;

/** The module specifiers a source file imports, statically or dynamically. */
function specifiers(source: string): string[] {
  const found = [
    ...source.matchAll(/^\s*(?:import|export)[^"';]*?from\s+"([^"]+)"/gm),
    ...source.matchAll(/^\s*import\s+"([^"]+)"/gm),
    ...source.matchAll(/\bimport\(\s*"([^"]+)"\s*\)/g),
  ].map(([, specifier]) => specifier as string);
  return [...new Set(found)];
}

/** The package a bare specifier names: `@scope/name` or `name`. */
function packageOf(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@")
    ? parts.slice(0, 2).join("/")
    : (parts[0] ?? specifier);
}

/** Whether a relative specifier from `from` lands on a written file. */
function resolves(files: Map<string, string>, from: string, specifier: string) {
  const target = path.posix.normalize(
    path.posix.join(path.posix.dirname(from), specifier.replace(/\?raw$/, "")),
  );
  const candidates = [
    target,
    target.replace(/\.js$/, ".ts"),
    target.replace(/\.js$/, ".tsx"),
  ];
  return candidates.some((candidate) => files.has(candidate));
}

describe("every import in the emitted application resolves", () => {
  for (const combo of combos) {
    it(label(combo), () => {
      const files = emit(combo);
      const manifest = JSON.parse(files.get("package.json") as string) as {
        imports: Record<string, string>;
        dependencies: Record<string, string>;
        devDependencies: Record<string, string>;
      };
      const declared = new Set([
        ...Object.keys(manifest.dependencies),
        ...Object.keys(manifest.devDependencies),
      ]);
      const unresolved: string[] = [];

      for (const [file, source] of files) {
        if (!SOURCE.test(file)) continue;
        for (const specifier of specifiers(source)) {
          // The compiler's output and the server build's are not written by
          // the generator: a script produces them.
          if (/__generated__|\/dist\//.test(specifier)) continue;
          if (specifier.startsWith(".")) {
            if (!resolves(files, file, specifier)) {
              unresolved.push(`${file}: ${specifier}`);
            }
          } else if (specifier.startsWith("#")) {
            const target = manifest.imports[specifier];
            if (!target || !files.has(target.replace(/^\.\//, ""))) {
              unresolved.push(`${file}: ${specifier}`);
            }
          } else if (
            !specifier.startsWith("node:") &&
            !builtinModules.includes(specifier) &&
            !declared.has(packageOf(specifier))
          ) {
            unresolved.push(`${file}: ${specifier} (not a dependency)`);
          }
        }
      }

      expect(unresolved).toEqual([]);
    });
  }
});

/** The keys a catalog file declares, in order. */
function catalogKeys(source: string): string[] {
  return [...source.matchAll(/^ {2}"([a-zA-Z0-9.]+)":/gm)].map(
    ([, key]) => key ?? "",
  );
}

/** Every key the English catalog can hold, with every answer on. */
const everyKey = catalogKeys(
  renderString(
    readFileSync(path.join(templatesDir, "src/i18n/en.ts.ejs"), "utf8"),
    withHelpers({
      name: "my-app",
      forms: true,
      appShell: true,
      intl: true,
      relay: true,
      demo: true,
      spa: false,
      ...textHelpers(true),
    }),
  ),
);

describe("the emitted message catalogs match the emitted code", () => {
  for (const combo of combos.filter((c) => c.intl)) {
    it(label(combo), () => {
      const files = emit(combo);
      const en = catalogKeys(files.get("src/i18n/en.ts") as string);
      // The other catalogs carry exactly English's keys.
      expect(catalogKeys(files.get("src/i18n/fr.ts") as string)).toEqual(en);
      expect(catalogKeys(files.get("src/i18n/ar.ts") as string)).toEqual(en);

      const code = [...files]
        .filter(([file]) => SOURCE.test(file) && !file.startsWith("src/i18n/"))
        .map(([, source]) => source)
        .join("\n");
      // A key a call names must be in the catalogs…
      const called = [
        ...new Set(
          [...code.matchAll(/\bt\(\s*"([a-zA-Z0-9.]+)"/g)].map(
            ([, key]) => key ?? "",
          ),
        ),
      ];
      expect(called.filter((key) => !en.includes(key))).toEqual([]);
      // …and so must any key of the full catalog the code names as a string
      // (a test translating a key, a constant a call reads later).
      expect(
        everyKey.filter(
          (key) => !en.includes(key) && code.includes(`"${key}"`),
        ),
      ).toEqual([]);
      // …and a key in the catalogs must be named by the application's own
      // code: in a call, or as data a call reads (`messageKey: "…"`).
      // Tests and stories do not count: a key only they name ships unused.
      const shipped = [...files]
        .filter(
          ([file]) =>
            SOURCE.test(file) &&
            !file.startsWith("src/i18n/") &&
            !/\.(test|stories)\.tsx?$/.test(file),
        )
        .map(([, source]) => source)
        .join("\n");
      expect(en.filter((key) => !shipped.includes(`"${key}"`))).toEqual([]);
    });
  }
});

describe("every component the #lib barrel exports is used", () => {
  for (const combo of combos) {
    it(label(combo), () => {
      const files = emit(combo);
      const barrel = files.get("src/lib/index.ts") as string;
      const exported = [
        ...barrel.matchAll(/default as (\w+)|export \{ (\w+) \}/g),
      ].map(([, a, b]) => (a ?? b) as string);
      // Used outside its own folder, by code that is not its test or story.
      const users = [...files]
        .filter(
          ([file]) =>
            SOURCE.test(file) &&
            file !== "src/lib/index.ts" &&
            !/\.(test|stories)\.tsx?$/.test(file),
        )
        .map(([file, source]) => ({ file, source }));
      const unused = exported.filter(
        (name) =>
          !users.some(
            ({ file, source }) =>
              !file.startsWith(`src/lib/${name}/`) &&
              new RegExp(`\\b${name}\\b`).test(source),
          ),
      );

      expect(unused).toEqual([]);
    });
  }
});

describe("the emitted application passes its own biome check", () => {
  for (const combo of combos) {
    it(label(combo), () => {
      const files = emit(combo);
      const sources = Object.fromEntries(
        [...files].filter(([file]) => SOURCE.test(file)),
      );

      // Lint rules and import sorting, warnings included, as `bun run check`
      // applies them in a scaffolded application.
      expect(checkWithBiome(sources)).toBeNull();
    });
  }
});
