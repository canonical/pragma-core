import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import copyPackage from "./copyPackage.js";

let workDir: string;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), "copy-package-"));
});

afterEach(() => {
  rmSync(workDir, { recursive: true });
});

describe("copyPackage", () => {
  it("copies the manifest, the compiler configuration, src/ and surface/, and links node_modules", () => {
    const packageDir = join(workDir, "package");
    const copyDir = join(workDir, "copy");
    for (const dir of ["src/deep", "surface", "node_modules", "dist"]) {
      mkdirSync(join(packageDir, dir), { recursive: true });
    }
    const files = [
      "package.json",
      "tsconfig.json",
      "tsconfig.build.json",
      "src/deep/index.ts",
      "surface/root.txt",
    ];
    for (const file of [...files, "dist/index.js", "README.md"]) {
      writeFileSync(join(packageDir, file), `text of ${file}\n`);
    }

    copyPackage(packageDir, copyDir);

    expect(readdirSync(copyDir).sort()).toEqual([
      "node_modules",
      "package.json",
      "src",
      "surface",
      "tsconfig.build.json",
      "tsconfig.json",
    ]);
    for (const file of files) {
      expect(readFileSync(join(copyDir, file), "utf8")).toBe(
        `text of ${file}\n`,
      );
    }
    expect(lstatSync(join(copyDir, "node_modules")).isSymbolicLink()).toBe(
      true,
    );
    expect(readlinkSync(join(copyDir, "node_modules"))).toBe(
      join(packageDir, "node_modules"),
    );
  });
});
