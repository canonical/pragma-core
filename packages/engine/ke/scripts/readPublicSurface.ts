import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import type { Node } from "typescript/unstable/ast";
import { API } from "typescript/unstable/async";
import listAugmentations from "./listAugmentations.js";
import listExports from "./listExports.js";
import listUnexportedTypes from "./listUnexportedTypes.js";
import type {
  Augmentation,
  Entry,
  ExportedName,
  ListedEntry,
  UnexportedType,
} from "./types.js";

/** Names the recorded file for one key of the exports map. */
function nameSurfaceFile(entryKey: string): string {
  return entryKey === "."
    ? "root.txt"
    : `${entryKey.slice(2).replaceAll("/", ".")}.txt`;
}

/** Indents the text of each declaration by two spaces, one line per item. */
function indentDeclarations(declarations: Node[]): string[] {
  return declarations.flatMap((declaration) =>
    declaration
      .getText(declaration.getSourceFile())
      .split("\n")
      .map((line) => `  ${line}`),
  );
}

/**
 * Reads the keys of the exports map of the package in `packageDir`, and
 * places each one's declaration file under `emitDir`.
 *
 * @throws When `package.json` has no `exports` map, when `declarationDir` is
 *   not a path, or when an entry has no `types` path.
 */
function locateEntries(
  packageDir: string,
  declarationDir: unknown,
  emitDir: string,
): Entry[] {
  const manifest: { exports?: Record<string, { types?: unknown }> } =
    JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"));
  if (!manifest.exports) {
    throw new Error(`package.json of ${packageDir} has no "exports" map.`);
  }
  if (typeof declarationDir !== "string") {
    throw new Error(
      `tsconfig.build.json of ${packageDir} sets no "declarationDir".`,
    );
  }
  return Object.entries(manifest.exports).map(([key, { types }]) => {
    if (typeof types !== "string") {
      throw new Error(
        `Entry "${key}" of the exports map of ${packageDir} has no "types" path.`,
      );
    }
    return {
      key,
      types,
      file: join(emitDir, relative(declarationDir, resolve(packageDir, types))),
    };
  });
}

/**
 * Emits the declarations of the package in `packageDir` into `emitDir`, with
 * the compiler that the package depends on and its `tsconfig.build.json`, and
 * without comments.
 *
 * @throws When the compiler reports an error, with the compiler's output.
 */
function emitDeclarations(packageDir: string, emitDir: string): void {
  const compiler = join(
    dirname(
      createRequire(join(packageDir, "package.json")).resolve(
        "typescript/package.json",
      ),
    ),
    "bin",
    "tsc",
  );
  const emit = spawnSync(
    process.execPath,
    [
      compiler,
      "-p",
      join(packageDir, "tsconfig.build.json"),
      "--emitDeclarationOnly",
      "--declarationMap",
      "false",
      "--removeComments",
      "--declarationDir",
      emitDir,
    ],
    { encoding: "utf8" },
  );
  if (emit.status !== 0) {
    throw new Error(
      `The compiler could not emit the declarations of ${packageDir}:\n${emit.stdout}${emit.stderr}`,
    );
  }
}

/** Renders the recorded text of one entry from its exported names. */
function renderEntry(names: ExportedName[]): string {
  const blocks = new Map<string, string>();
  for (const { name, isTypeOnly, declarations } of names) {
    blocks.set(
      name,
      [
        isTypeOnly ? `type ${name}` : name,
        ...indentDeclarations(declarations),
      ].join("\n"),
    );
  }
  return [...blocks.keys()]
    .sort()
    .map((name) => `${blocks.get(name)}\n`)
    .join("");
}

/** Renders the recorded text of the unexported types, sorted by block. */
function renderUnexportedTypes(unexported: UnexportedType[]): string {
  return unexported
    .map(({ label, declarations, reachedBy }) => {
      const users = [...reachedBy]
        .map(([key, names]) => `${key}: ${[...names].sort().join(", ")}`)
        .join("; ");
      return `${[`${label} <- ${users}`, ...indentDeclarations(declarations)].join("\n")}\n`;
    })
    .sort()
    .join("");
}
/** Renders the recorded text of the augmentations, in the order given. */
function renderAugmentations(augmentations: Augmentation[]): string {
  return augmentations
    .map(
      ({ label, declaration }) =>
        `${[label, ...indentDeclarations([declaration])].join("\n")}\n`,
    )
    .join("");
}

/**
 * Reads the public surface of the package in `packageDir` from its sources.
 *
 * The public surface is what the `exports` map of `package.json` offers: for
 * each entry, every exported name and the text of its declarations. It is read
 * from declarations that the compiler the package depends on emits, with
 * `tsconfig.build.json`, into a temporary directory that is removed before
 * this function returns; `dist/` is neither read nor written. Comments are
 * left out of the emitted declarations, so editing documentation does not
 * change the result.
 *
 * Returns the expected content of the `surface/` directory, keyed by file
 * name:
 *
 * - One file per entry: `root.txt` for `"."`, and for `"./a/b"` the file
 *   `a.b.txt`. Names are sorted by code unit. Each name is on a line of its
 *   own, prefixed with `type ` when `listExports` marks it type-only, and is
 *   followed by the text of each of its declarations, indented by two spaces.
 *   A name that stands for a whole module (`export * as ns from "./x.js"`) is
 *   listed as that module's exports, each named `ns.<member>`.
 * - `unexported-types.txt`: one block for each declaration that
 *   `listUnexportedTypes` returns: the ones an exported declaration reaches
 *   and no entry of the package exports. The first line is
 *   `<name> (<declaring file>) <- <entry>: <exported names>`, with
 *   `; <entry>: <exported names>` for each further entry; the text of the
 *   declarations follows, indented by two spaces. Blocks are sorted by code
 *   unit.
 * - `augmentations.txt`: one block for each `declare module "…"` and
 *   `declare global` that `listAugmentations` returns: the ones in a
 *   declaration file that an entry loads. The first line is
 *   `declare module "<name>" (<declaring file>)` or
 *   `declare global (<declaring file>)`; the text of the block follows,
 *   indented by two spaces. Blocks are in the order of their files' names.
 *
 * Every entry of the `exports` map must carry a `types` path under the
 * `declarationDir` of `tsconfig.build.json`.
 *
 * The declarations are emitted outside the package, where other packages do
 * not resolve, so a signature taken from another package cannot be listed.
 * An entry that re-exports from another package is refused, whether it takes
 * one name (`export { x } from "<package>"`) or all of them
 * (`export * from "<package>"`).
 *
 * The declarations are read through the compiler's programmatic entry points,
 * which TypeScript 7 publishes only as `typescript/unstable/*`. A compiler
 * update inside the range the package allows can therefore require a change
 * here.
 *
 * `@canonical/ke-graphql` runs this function on itself, from this file.
 *
 * @param packageDir - Absolute path of the package directory.
 * @returns File name to expected text, for every file of `surface/`.
 * @throws When `package.json` has no `exports` map, when
 *   `tsconfig.build.json` sets no `declarationDir`, when an entry has no
 *   `types` path, when the package has no compiler installed, when the
 *   compiler reports an error, when an entry has no emitted declaration
 *   file, or when an entry re-exports from another package.
 */
export default async function readPublicSurface(
  packageDir: string,
): Promise<Map<string, string>> {
  const emitDir = realpathSync(mkdtempSync(join(tmpdir(), "public-surface-")));
  const api = new API({ cwd: packageDir });
  try {
    const { options } = await api.parseConfigFile(
      join(packageDir, "tsconfig.build.json"),
    );
    const entries = locateEntries(packageDir, options.declarationDir, emitDir);
    emitDeclarations(packageDir, emitDir);
    const snapshot = await api.updateSnapshot({
      openFiles: entries.map((entry) => entry.file),
    });

    const listed: ListedEntry[] = [];
    for (const { key, types, file } of entries) {
      const project = await snapshot.getDefaultProjectForFile(file);
      const sourceFile = await project?.program.getSourceFile(file);
      const moduleSymbol =
        sourceFile && (await project?.checker.getSymbolAtLocation(sourceFile));
      if (!project || !moduleSymbol) {
        throw new Error(
          `Entry "${key}" has no emitted declaration file: "${types}" is not a module under ${options.declarationDir}.`,
        );
      }
      listed.push({
        key,
        checker: project.checker,
        names: await listExports(project.checker, moduleSymbol, key),
      });
    }
    const augmentations: Augmentation[] = [];
    for (const { program } of snapshot.getProjects()) {
      augmentations.push(...(await listAugmentations(program, emitDir)));
    }

    const surface = new Map<string, string>();
    for (const { key, names } of listed) {
      surface.set(nameSurfaceFile(key), renderEntry(names));
    }
    surface.set(
      "unexported-types.txt",
      renderUnexportedTypes(await listUnexportedTypes(listed, emitDir)),
    );
    surface.set("augmentations.txt", renderAugmentations(augmentations));
    return surface;
  } finally {
    await api.close();
    rmSync(emitDir, { recursive: true });
  }
}
