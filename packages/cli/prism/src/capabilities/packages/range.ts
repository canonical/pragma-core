/**
 * Semantic versions and the five range forms a package may ask for.
 *
 * Deliberately small: `1.2.0` (exactly), `^1.2.0` (same major, or same minor
 * below 1.0.0), `~1.2.0` (same minor), `>=1.2.0`, and `*` (any release). A
 * pre-release (`1.2.0-rc.1`) satisfies only a range that names it exactly, so
 * a range never drifts onto an unfinished release.
 */

/** A parsed semantic version. */
export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
  /** The pre-release identifiers, empty for a release. */
  readonly pre: readonly string[];
}

/** A parsed range. */
export type Range =
  | { readonly kind: "any" }
  | {
      readonly kind: "exact" | "caret" | "tilde" | "atLeast";
      readonly version: Version;
    };

const VERSION =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;

/**
 * Parse a semantic version.
 *
 * @param text - The version, without a leading `v`.
 * @returns The version, or `undefined` when it is not one.
 */
export function parseVersion(text: string): Version | undefined {
  const match = VERSION.exec(text);
  if (match === null) return undefined;
  const [, major, minor, patch, pre] = match;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    pre: pre === undefined ? [] : pre.split("."),
  };
}

/**
 * Parse a range.
 *
 * @param text - One of the five forms.
 * @returns The range, or `undefined` when it is none of them.
 */
export function parseRange(text: string): Range | undefined {
  if (text === "*") return { kind: "any" };
  const forms = [
    ["^", "caret"],
    ["~", "tilde"],
    [">=", "atLeast"],
  ] as const;
  for (const [mark, kind] of forms) {
    if (text.startsWith(mark)) {
      const version = parseVersion(text.slice(mark.length));
      return version === undefined ? undefined : { kind, version };
    }
  }
  const version = parseVersion(text);
  return version === undefined ? undefined : { kind: "exact", version };
}

/** Compare two pre-release identifier lists by the semver rules. */
function comparePre(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return b.length - a.length;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i] as string;
    const y = b[i] as string;
    if (x === y) continue;
    const nx = /^\d+$/.test(x);
    const ny = /^\d+$/.test(y);
    if (nx && ny) return Number(x) - Number(y);
    if (nx !== ny) return nx ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return a.length - b.length;
}

/**
 * Compare two versions.
 *
 * @returns Negative when `a` is older, positive when newer, zero when equal.
 */
export function compareVersions(a: Version, b: Version): number {
  return (
    a.major - b.major ||
    a.minor - b.minor ||
    a.patch - b.patch ||
    comparePre(a.pre, b.pre)
  );
}

/**
 * Whether a version satisfies a range.
 *
 * @param version - The version, as text.
 * @param range - The range, as text.
 * @returns False when either does not parse.
 */
export function satisfies(version: string, range: string): boolean {
  const v = parseVersion(version);
  const r = parseRange(range);
  if (v === undefined || r === undefined) return false;
  if (r.kind === "exact") return compareVersions(v, r.version) === 0;
  if (v.pre.length > 0) return false;
  if (r.kind === "any") return true;
  const floor = r.version;
  if (compareVersions(v, floor) < 0) return false;
  switch (r.kind) {
    case "atLeast":
      return true;
    case "tilde":
      return v.major === floor.major && v.minor === floor.minor;
    case "caret":
      if (floor.major > 0) return v.major === floor.major;
      if (floor.minor > 0) return v.major === 0 && v.minor === floor.minor;
      return v.major === 0 && v.minor === 0 && v.patch === floor.patch;
  }
}

/**
 * The newest version that satisfies a range.
 *
 * @param versions - The candidates.
 * @param range - The range.
 * @returns The newest satisfying version, or `undefined` when none does.
 */
export function maxSatisfying(
  versions: readonly string[],
  range: string,
): string | undefined {
  let best: { text: string; version: Version } | undefined;
  for (const text of versions) {
    const version = parseVersion(text);
    if (version === undefined || !satisfies(text, range)) continue;
    if (best === undefined || compareVersions(version, best.version) > 0) {
      best = { text, version };
    }
  }
  return best?.text;
}
