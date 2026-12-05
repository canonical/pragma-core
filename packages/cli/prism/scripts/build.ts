/**
 * Build script for the `prism` command line.
 *
 * Two steps: (1) codegen the create surface (`createSurface.generated.ts`),
 * then (2) compile `src/` to `dist/` with `tsc`.
 *
 * A GATE's build sets PRAGMA_BUILD_SKIP_DOCS=1, and the generated module then
 * runs in CHECK mode (`scripts/codegen.ts`): a stale committed module FAILS the
 * build loudly, naming itself and `bun run build` as the repair, so every drift
 * guard compares the bytes git actually holds.
 *
 * WHAT SHIPS is emitted JavaScript on a `node` shebang — `dist/src/bin.js`,
 * the `bin` entry, and `dist/src/run.js`, the entry a distribution built on
 * prism runs through — not a standalone executable. Cold start is preserved by
 * construction: under `tsc` every module is its own file behind the program's
 * lazy `import()` boundaries.
 */

import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkModeFromEnv, generateCreateSurface } from "./codegen.js";

const scriptsUrl = new URL(".", import.meta.url);

/** The emit target, cleared before every build so it holds only this build. */
const DIST_DIR = fileURLToPath(new URL("../dist/", scriptsUrl));

const { surfaced } = generateCreateSurface({
  check: checkModeFromEnv(process.env),
});
console.log(
  `Projected ${surfaced} generator binding(s) → createSurface.generated.ts`,
);

// CLEAR `dist` FIRST. `tsc` writes into `outDir`; it never prunes it, and
// `files` publishes the whole directory — so outputs for deleted or renamed
// sources would ship.
rmSync(DIST_DIR, { recursive: true, force: true });

// `tsc` runs as a child: the emit config lives in `tsconfig.build.json`, and a
// non-zero exit is the whole error contract we need. The workspace's own tsc,
// not whatever is on PATH.
const emit = spawnSync("tsc", ["-p", "tsconfig.build.json"], {
  cwd: fileURLToPath(new URL("..", scriptsUrl)),
  stdio: "inherit",
  env: {
    ...process.env,
    PATH: `${fileURLToPath(new URL("../node_modules/.bin", scriptsUrl))}:${process.env.PATH ?? ""}`,
  },
});

if (emit.error || emit.status !== 0) {
  console.error(`Build failed${emit.error ? `: ${emit.error.message}` : ""}`);
  process.exit(1);
}

// The success sentinel, written LAST and only on a clean emit: `tsc` writes its
// outputs even when it exits non-zero, so `testing/build.globalSetup.ts` reads
// THIS file, not the entry.
writeFileSync(fileURLToPath(new URL("../dist/.build-ok", scriptsUrl)), "");

console.log("Built dist/ (tsc)");
