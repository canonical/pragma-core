/**
 * Build script for the `pragma` distribution.
 *
 * Three steps: (1) project the generators `create` binds into
 * `src/embedded/createSurface.generated.ts`, (2) emit the reference docs
 * (`docs/reference/`) from the program as this distribution installs it, then
 * (3) compile the entry and the distribution's data to `dist/` with `tsc`.
 *
 * A GATE's build sets PRAGMA_BUILD_SKIP_DOCS=1: the generator surface runs in
 * CHECK mode (a stale committed module FAILS the build, naming itself) and no
 * docs are written — writing either would silently REPAIR a stale committed
 * tree in the same run, before the drift guards read it. `bun run build` and
 * `gen:reference` are the writers.
 *
 * ONE PASS IS SELF-CONSISTENT: when the projection rewrites the surface, this
 * process's `capabilities` still carry the previous one, so the docs are
 * emitted by a fresh `scripts/genReference.ts` child instead.
 */

import "./installDistribution.js";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  checkModeFromEnv,
  projectGeneratorSurface,
  writeGeneratorSurface,
} from "../../prism/scripts/codegen.js";
import { capabilities } from "../../prism/src/capabilities/index.js";
import { emitReference } from "../../prism/src/kernel/spec/emitReference.js";
import { distribution } from "../pragma.conf.js";

const scriptsUrl = new URL(".", import.meta.url);

/** The emit target, cleared before every build so it holds only this build. */
const DIST_DIR = fileURLToPath(new URL("../dist/", scriptsUrl));

/** The committed generator surface the projection writes back. */
const SURFACE_OUT = fileURLToPath(
  new URL("../src/embedded/createSurface.generated.ts", scriptsUrl),
);

/** The committed reference tree the generator writes back. */
const REFERENCE_DIR = fileURLToPath(new URL("../docs/reference/", scriptsUrl));

/**
 * Write the generated Markdown reference (`emitReference(capabilities)`) into
 * `docs/reference/`, one file per page. A page is written ONLY when its bytes
 * differ, keeping a rebuild a working-tree no-op, and any committed `.md` the
 * emitter no longer produces is pruned.
 *
 * @returns The number of pages actually written (changed).
 * @note Impure — reads, writes, and prunes the `docs/reference` tree.
 */
function writeReferenceDocs(): number {
  mkdirSync(REFERENCE_DIR, { recursive: true });
  const emitted = emitReference(capabilities);
  let written = 0;
  for (const [relPath, content] of emitted) {
    const out = join(REFERENCE_DIR, relPath);
    if (!existsSync(out) || readFileSync(out, "utf-8") !== content) {
      writeFileSync(out, content);
      written += 1;
    }
  }
  for (const name of readdirSync(REFERENCE_DIR).sort()) {
    if (name.endsWith(".md") && !emitted.has(name)) {
      unlinkSync(join(REFERENCE_DIR, name));
    }
  }
  return written;
}

export { writeReferenceDocs };

if (import.meta.main) {
  const check = checkModeFromEnv(process.env);
  const paths = (distribution.config.generators?.bindings ?? []).flatMap(
    (binding) => binding.paths,
  );
  const generators = (await distribution.loadGenerators?.()) ?? {};
  const { surfaced, changed } = writeGeneratorSurface({
    surface: projectGeneratorSurface(paths, generators),
    out: SURFACE_OUT,
    check,
  });
  console.log(
    `Projected ${surfaced} generator binding(s) → createSurface.generated.ts`,
  );

  if (check) {
    console.log("Skipped reference docs (PRAGMA_BUILD_SKIP_DOCS=1)");
  } else if (changed) {
    const docs = spawnSync("bun", ["run", "scripts/genReference.ts"], {
      cwd: fileURLToPath(new URL("..", scriptsUrl)),
      stdio: "inherit",
    });
    if (docs.error || docs.status !== 0) {
      console.error("Reference docs emit failed");
      process.exit(1);
    }
  } else {
    const changedDocs = writeReferenceDocs();
    console.log(
      `Wrote ${changedDocs} changed reference page(s) → docs/reference/`,
    );
  }

  rmSync(DIST_DIR, { recursive: true, force: true });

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

  // The success sentinel, written LAST and only on a clean emit.
  writeFileSync(fileURLToPath(new URL("../dist/.build-ok", scriptsUrl)), "");
  console.log("Built dist/ (tsc)");
}
