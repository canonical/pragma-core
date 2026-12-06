import { describe, expect, it } from "vitest";
import {
  EMPTY_LOCK,
  type Lockfile,
  parseLock,
  serializeLock,
} from "./lockfile.js";

const LOCK: Lockfile = {
  lockfileVersion: 1,
  packages: {
    zeta: {
      version: "1.0.0",
      source: { kind: "path", path: "vendor/zeta" },
      contentHash: `sha256-${"a".repeat(64)}`,
      dependencies: { alpha: "^2.0.0" },
    },
    alpha: {
      version: "2.1.0",
      source: { kind: "git", url: "https://example.test/a.git", tag: "v2.1.0" },
      commit: "b".repeat(40),
      contentHash: `sha256-${"e".repeat(64)}`,
      dependencies: {},
    },
    beta: {
      version: "3.0.0",
      source: { kind: "npm", name: "@org/beta", range: "^3.0.0" },
      tarball: "https://registry.npmjs.org/@org/beta/-/beta-3.0.0.tgz",
      integrity: `sha512-${"A".repeat(86)}==`,
      contentHash: `sha256-${"f".repeat(64)}`,
      dependencies: {},
    },
  },
  configPacks: {
    "@org/pack": {
      source: "git+https://example.test/p.git#main",
      commit: "c".repeat(40),
      contentHash: `sha256-${"d".repeat(64)}`,
    },
  },
};

/** The parsed lock as a hand edit sees it: any JSON at any depth. */
// biome-ignore lint/suspicious/noExplicitAny: a hand edit reaches into arbitrary JSON.
type RawLock = Record<string, any>;

const edit = (mutate: (raw: RawLock) => void): string => {
  const raw = JSON.parse(serializeLock(LOCK));
  mutate(raw);
  return JSON.stringify(raw);
};

describe("the lock file", () => {
  it("round-trips, sorted, so the same lock is the same bytes", () => {
    const text = serializeLock(LOCK);
    expect(parseLock(text, "x.lock")).toEqual(LOCK);
    expect(serializeLock(parseLock(text, "x.lock"))).toBe(text);
    expect(Object.keys(JSON.parse(text).packages)).toEqual([
      "alpha",
      "beta",
      "zeta",
    ]);
    expect(serializeLock(EMPTY_LOCK)).toBe(
      '{\n  "lockfileVersion": 1,\n  "packages": {},\n  "configPacks": {}\n}\n',
    );
  });

  it("refuses another lockfileVersion", () => {
    expect(() =>
      parseLock(
        edit((r) => {
          r.lockfileVersion = 2;
        }),
        "x.lock",
      ),
    ).toThrow(/reads version 1/);
  });

  it.each<[string, (raw: RawLock) => void, RegExp]>([
    [
      "an unknown key",
      (r) => {
        r.packages.zeta.postinstall = "rm -rf /";
      },
      /unknown key "postinstall"/,
    ],
    [
      "a pin of the wrong kind",
      (r) => {
        r.packages.zeta.commit = "e".repeat(40);
      },
      /unknown key "commit"/,
    ],
    [
      "a missing pin",
      (r) => {
        delete r.packages.alpha.commit;
      },
      /commit is missing/,
    ],
    [
      "a short commit",
      (r) => {
        r.packages.alpha.commit = "abc";
      },
      /commit is malformed/,
    ],
    [
      "an option-looking git URL",
      (r) => {
        r.packages.alpha.source.url = "-oProxyCommand=x";
      },
      /begins with "-"/,
    ],
    [
      "a subpath that climbs out",
      (r) => {
        r.packages.alpha.source.subpath = "../..";
      },
      /inside the repository/,
    ],
    [
      "a name that is a path",
      (r) => {
        r.packages["../x"] = r.packages.zeta;
      },
      /is not a package name/,
    ],
    [
      "a wrong type",
      (r) => {
        r.packages.beta.version = 3;
      },
      /version is malformed/,
    ],
    [
      "a bad integrity",
      (r) => {
        r.packages.beta.integrity = "sha1-abc";
      },
      /integrity is malformed/,
    ],
  ])("refuses a hand edit adding %s", (_, mutate, message) => {
    expect(() => parseLock(edit(mutate), "x.lock")).toThrow(message);
  });

  it("refuses text that is not JSON, and says how to recover", () => {
    try {
      parseLock("{", "x.lock");
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).toMatch(/not valid JSON/);
      expect(
        (error as { recovery?: { message: string } }).recovery?.message,
      ).toMatch(/version control/);
    }
  });
});
