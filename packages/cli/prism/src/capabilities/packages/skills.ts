/**
 * A scope's package skills: read from exactly the files each package was
 * pinned with, copied into one content-addressed folder in the cache (the
 * scope's skill view), and seen only in that scope.
 *
 * Nothing is linked into the global skills root or into a harness folder: a
 * project's packages are its own, and the skills a git URL brings are
 * instructions an agent follows. `skill list` and `skill lookup` read the view
 * of the scope they run in (`skill/discover.ts`), and `setup skills` links it
 * into that scope's harness folders only when asked.
 *
 * The view holds copies, never links, of the files `readPackage` returned — so
 * the dot rule, the link refusal and the size bounds that pin a package also
 * bound what its skills can be.
 */

import { createHash, randomBytes } from "node:crypto";
import {
  type Dirent,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { PragmaError } from "../../kernel/error/index.js";
import { VIEW_PACKAGES_FILE } from "../../kernel/runtime/lockState.js";
import { skillViewsDir } from "../../kernel/runtime/paths.js";
import {
  bundledSkillsDir,
  discoverSkillsFrom,
  installedSkillsDir,
  parseFrontmatter,
} from "../skill/discover.js";
import type { PackageContents } from "./files.js";

/** One skill a package brings. */
export interface PackageSkill {
  /** Its name, from the frontmatter of its SKILL.md. */
  readonly name: string;
  /** Its folder's name, the name it is linked under. */
  readonly folderName: string;
  /** The package that brings it. */
  readonly packageName: string;
  /** Its files, relative to its folder, with where they are read from. */
  readonly files: readonly {
    readonly path: string;
    readonly absolute: string;
  }[];
}

/**
 * The skills of a package read by `readPackage`: every folder directly under
 * its skills folder whose `SKILL.md` is among the files read, with the files
 * read under that folder and nothing else.
 *
 * @param contents - The package, as `readPackage` returned it.
 * @returns Its skills; a SKILL.md without a name is skipped, as discovery does.
 * @note Impure — reads each SKILL.md.
 */
export function packageSkills(contents: PackageContents): PackageSkill[] {
  const prefix = `${contents.manifest.skills}/`;
  const byFolder = new Map<string, { path: string; absolute: string }[]>();
  for (const file of contents.files) {
    if (!file.path.startsWith(prefix)) continue;
    const rest = file.path.slice(prefix.length);
    const slash = rest.indexOf("/");
    if (slash === -1) continue;
    const folder = rest.slice(0, slash);
    const files = byFolder.get(folder) ?? [];
    files.push({ path: rest.slice(slash + 1), absolute: file.absolute });
    byFolder.set(folder, files);
  }
  const skills = toSkills(byFolder, contents.manifest.name);
  for (const skill of skills) checkSkillName(skill);
  return skills;
}

/** The only shape an added package's skill name may take. */
const SKILL_NAME = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Refuse an added package's skill whose folder name or SKILL.md name is not
 * lowercase ASCII letters, digits and hyphens, or whose two names differ: a
 * look-alike (a Cyrillic letter, a full-width one, a zero-width joiner, a
 * combining mark) could otherwise pass for another skill's name.
 */
function checkSkillName(skill: PackageSkill): void {
  if (
    !SKILL_NAME.test(skill.folderName) ||
    !SKILL_NAME.test(skill.name) ||
    skill.folderName !== skill.name
  ) {
    throw PragmaError.configError(
      `The skill folder ${JSON.stringify(skill.folderName)} of ${skill.packageName} is named ${JSON.stringify(skill.name)} in its SKILL.md: a package's skill is named by lowercase ASCII letters, digits and hyphens, starting with a letter or digit, and its folder and its SKILL.md name must be the same.`,
    );
  }
}

/** Name each folder from its SKILL.md, dropping folders without one. */
function toSkills(
  byFolder: ReadonlyMap<string, { path: string; absolute: string }[]>,
  packageName: string,
): PackageSkill[] {
  const skills: PackageSkill[] = [];
  for (const [folderName, files] of [...byFolder].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  )) {
    const skillFile = files.find((file) => file.path === "SKILL.md");
    if (skillFile === undefined) continue;
    const name = parseFrontmatter(
      readFileSync(skillFile.absolute, "utf-8"),
    )?.name;
    if (name === undefined) continue;
    skills.push({ name, folderName, packageName, files });
  }
  return skills;
}

/**
 * The skills of a pack the configuration declares, read by the same rule as a
 * package's: plain files only, by `lstat`, dot-entries skipped, links
 * skipped rather than followed.
 *
 * @param root - The pack's root.
 * @param packName - The pack's name.
 * @returns Its skills.
 * @note Impure — reads the filesystem.
 */
export function configPackSkills(
  root: string,
  packName: string,
): PackageSkill[] {
  const skillsDir = join(root, "skills");
  const byFolder = new Map<string, { path: string; absolute: string }[]>();
  const walk = (dir: string, folder: string): void => {
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const absolute = join(dir, entry.name);
      const stat = lstatSync(absolute);
      if (stat.isDirectory()) walk(absolute, folder);
      else if (stat.isFile()) {
        const files = byFolder.get(folder) ?? [];
        files.push({
          path: relative(join(skillsDir, folder), absolute)
            .split(sep)
            .join("/"),
          absolute,
        });
        byFolder.set(folder, files);
      }
    }
  };
  let folders: Dirent[];
  try {
    folders = readdirSync(skillsDir, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const folder of folders) {
    if (folder.name.startsWith(".") || !folder.isDirectory()) continue;
    walk(join(skillsDir, folder.name), folder.name);
  }
  return toSkills(byFolder, packName);
}

/**
 * Refuse an added package's skill that takes the name, or the folder name, of
 * a skill the distribution ships (its bundled skills, and the skills of the
 * packs its configuration declares) or of another added package's skill.
 *
 * @param shipped - The skills of the packs the configuration declares.
 * @param added - The skills of the added packages.
 * @throws PragmaError CONFIG_ERROR naming both claimants.
 */
export function checkSkillNames(
  shipped: readonly PackageSkill[],
  added: readonly PackageSkill[],
): void {
  // Compared case-folded and normalised: on a case-insensitive file system
  // `Add-Standard` and `add-standard` are one folder.
  const key = (kind: string, value: string): string =>
    `${kind}:${value.normalize("NFC").toLowerCase()}`;
  const claimed = new Map<string, string>();
  const claim = (
    skill: { readonly name: string; readonly folderName: string },
    owner: string,
  ): void => {
    claimed.set(key("name", skill.name), owner);
    claimed.set(key("folder", skill.folderName), owner);
  };
  const bundled = bundledSkillsDir();
  for (const skill of bundled === undefined
    ? []
    : discoverSkillsFrom([bundled])) {
    claim(skill, "the distribution");
  }
  for (const skill of discoverSkillsFrom([installedSkillsDir()])) {
    claim(skill, "the distribution's installed skills");
  }
  for (const skill of shipped) claim(skill, "the distribution");
  for (const skill of added) {
    for (const [kind, value] of [
      ["name", skill.name],
      ["folder", skill.folderName],
    ] as const) {
      const owner = claimed.get(key(kind, value));
      if (owner !== undefined && owner !== skill.packageName) {
        throw PragmaError.configError(
          `The skill ${skill.name} of ${skill.packageName} takes the ${kind === "folder" ? `folder name ${skill.folderName}` : "name"} of a skill shipped by ${owner}.`,
          {
            recovery: {
              message:
                "Rename the skill (its folder and its SKILL.md name) in the added package.",
            },
          },
        );
      }
    }
    claim(skill, skill.packageName);
  }
}

/**
 * Write the scope's skill view: one folder per skill, holding copies of its
 * files, in a folder named by the hash of everything in it.
 *
 * @param skills - The skills, already checked.
 * @returns The view's hash (its folder name), or `undefined` when there are no
 *   skills.
 * @note Impure — writes the cache.
 */
export function writeSkillView(
  skills: readonly PackageSkill[],
): string | undefined {
  if (skills.length === 0) return undefined;
  const hash = createHash("sha256");
  for (const skill of skills) {
    for (const file of [...skill.files].sort((a, b) =>
      a.path < b.path ? -1 : 1,
    )) {
      const digest = createHash("sha256")
        .update(readFileSync(file.absolute))
        .digest("hex");
      hash.update(`${skill.folderName}/${file.path}\0${digest}\n`);
    }
  }
  const packages = Object.fromEntries(
    skills.map((skill) => [skill.folderName, skill.packageName]),
  );
  hash.update(JSON.stringify(packages));
  const viewHash = hash.digest("hex");
  const dir = join(skillViewsDir(), viewHash);
  if (existsSync(dir)) return viewHash;
  mkdirSync(skillViewsDir(), { recursive: true });
  const staging = join(
    skillViewsDir(),
    `.staging-${randomBytes(8).toString("hex")}`,
  );
  try {
    for (const skill of skills) {
      for (const file of skill.files) {
        const target = join(staging, skill.folderName, file.path);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, readFileSync(file.absolute), {
          mode: 0o644,
          flag: "wx",
        });
      }
    }
    writeFileSync(join(staging, VIEW_PACKAGES_FILE), JSON.stringify(packages), {
      mode: 0o644,
    });
    renameSync(staging, dir);
  } catch (error) {
    rmSync(staging, { recursive: true, force: true });
    if (!existsSync(dir)) throw error;
  }
  return viewHash;
}
