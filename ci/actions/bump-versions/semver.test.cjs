/**
 * Tests the 0.x minor-bump rule version.sh applies to lerna's proposal for a
 * pre-release. Each case is the version lerna proposes from the commits since
 * the last release, and the version that is released instead.
 *
 * Run: node --test semver.test.cjs
 */

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { describe, it } = require("node:test");

const SCRIPT = path.join(__dirname, "semver.cjs");

function runZeroMajor(current, proposed, preid) {
  return execFileSync(
    "node",
    [SCRIPT, "zero-major", current, proposed, preid],
    {
      encoding: "utf8",
    },
  ).trim();
}

describe("semver.cjs", () => {
  describe("zero-major", () => {
    it("a BREAKING CHANGE footer at 0.x bumps the minor", () => {
      assert.equal(
        runZeroMajor("0.49.0", "1.0.0-experimental.0", "experimental"),
        "0.50.0-experimental.0",
      );
    });

    it("a BREAKING CHANGE footer on a minor pre-release takes its next pre-release", () => {
      assert.equal(
        runZeroMajor("0.50.0-experimental.0", "1.0.0-experimental.0", "experimental"),
        "0.50.0-experimental.1",
      );
    });

    it("a BREAKING CHANGE footer on a patch pre-release bumps the minor", () => {
      assert.equal(
        runZeroMajor("0.49.1-experimental.2", "1.0.0-experimental.0", "experimental"),
        "0.50.0-experimental.0",
      );
    });

    it("a BREAKING CHANGE footer under a new identifier restarts the count", () => {
      assert.equal(
        runZeroMajor("0.50.0-alpha.2", "1.0.0-beta.0", "beta"),
        "0.50.0-beta.0",
      );
    });

    it("a ! without footer keeps lerna's proposal", () => {
      // The changelog preset does not parse `type(scope)!:`, so lerna proposes
      // what the other commits ask for, at least a patch.
      assert.equal(
        runZeroMajor("0.49.0", "0.49.1-experimental.0", "experimental"),
        "0.49.1-experimental.0",
      );
    });

    it("a feature keeps lerna's minor proposal", () => {
      assert.equal(
        runZeroMajor("0.49.0", "0.50.0-experimental.0", "experimental"),
        "0.50.0-experimental.0",
      );
    });

    it("a fix keeps lerna's patch proposal", () => {
      assert.equal(
        runZeroMajor("0.50.0-experimental.0", "0.50.0-experimental.1", "experimental"),
        "0.50.0-experimental.1",
      );
    });

    it("a breaking change from 1.x keeps the major bump", () => {
      assert.equal(
        runZeroMajor("1.4.0", "2.0.0-experimental.0", "experimental"),
        "2.0.0-experimental.0",
      );
    });

    it("invalid input exits with status 2", () => {
      assert.throws(
        () => runZeroMajor("0.49.0", "not-a-version", "experimental"),
        (error) => error.status === 2,
      );
      assert.throws(
        () => runZeroMajor("0.49.0", "1.0.0-experimental.0", "bad.id"),
        (error) => error.status === 2,
      );
    });
  });
});
