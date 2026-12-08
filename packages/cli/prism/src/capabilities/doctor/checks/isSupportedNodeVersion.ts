/**
 * Whether a Node.js version satisfies the range this package declares in its
 * own `engines.node`, surfaced as `SUPPORTED_NODE_RANGE` in `constants.ts`.
 *
 * The range is expressed here as a comparison rather than parsed: the CLI
 * carries no semver dependency, and one range does not justify a range parser.
 * What keeps the two honest is `isSupportedNodeVersion.test.ts`, which builds an
 * independent predicate straight from the declared range string and requires
 * the two to agree across a version grid — so a change to `engines.node` that
 * is not mirrored here fails the suite rather than shipping.
 *
 * The range is every release from Node 24 on, the lines the CI tests, so a
 * comparison of the major version expresses it.
 *
 * @param version - A Node version string, e.g. `process.versions.node`.
 * @returns Whether the version falls inside the declared range.
 */
export function isSupportedNodeVersion(version: string): boolean {
  // A semver range excludes prereleases unless a comparator opts into them, and
  // `engines.node` opts into none. So `24.0.0-rc.1` is outside the declared
  // range even though its numeric part is inside it, and reporting it as
  // supported would be doctor passing a runtime the install contract rejects.
  if (version.includes("-")) return false;

  const [rawMajor, rawMinor] = version.split(".");
  const major = Number(rawMajor);
  const minor = Number(rawMinor);

  if (!Number.isInteger(major) || !Number.isInteger(minor)) return false;
  return major >= 24;
}
