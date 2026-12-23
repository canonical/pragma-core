import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { makeTarball } from "../../testing/helpers/tarball.js";
import { TAR_LIMITS, unpackTarball } from "./tar.js";

const dest = () => mkdtempSync(join(tmpdir(), "tar-"));

describe("unpacking an npm tarball", () => {
  it("writes files and folders under the destination, dropping package/", () => {
    const dir = dest();
    const count = unpackTarball(
      makeTarball([
        { name: "package/", type: "5" },
        { name: "package/prism.json", content: "{}" },
        { name: "package/data/a.ttl", content: "x" },
      ]),
      dir,
    );
    expect(count).toBe(2);
    expect(readFileSync(join(dir, "data/a.ttl"), "utf-8")).toBe("x");
    expect(statSync(join(dir, "prism.json")).mode & 0o111).toBe(0);
  });

  it("refuses ../ entries and writes nothing outside", () => {
    const parent = dest();
    const dir = join(parent, "pkg");
    mkdirSync(dir);
    expect(() =>
      unpackTarball(
        makeTarball([{ name: "package/../../evil", content: "x" }]),
        dir,
      ),
    ).toThrow(/climbs out/);
    expect(existsSync(join(parent, "evil"))).toBe(false);
  });

  it("refuses an absolute entry", () => {
    expect(() =>
      unpackTarball(
        makeTarball([{ name: "/etc/passwd", content: "x" }]),
        dest(),
      ),
    ).toThrow(/absolute path/);
  });

  it("refuses a symbolic link entry and a hard link entry", () => {
    const dir = dest();
    expect(() =>
      unpackTarball(
        makeTarball([{ name: "package/data", type: "2", linkname: "/etc" }]),
        dir,
      ),
    ).toThrow(/symbolic link/);
    expect(readdirSync(dir)).toEqual([]);
    expect(() =>
      unpackTarball(
        makeTarball([
          { name: "package/x", type: "1", linkname: "/etc/passwd" },
        ]),
        dest(),
      ),
    ).toThrow(/hard link/);
  });

  it("refuses an entry over the size limit before reading it", () => {
    expect(() =>
      unpackTarball(
        makeTarball([
          { name: "package/big", declaredSize: TAR_LIMITS.maxEntryBytes + 1 },
        ]),
        dest(),
      ),
    ).toThrow(/over the .*-byte limit/);
  });

  it("refuses an archive that unpacks past the total bound", () => {
    expect(() =>
      unpackTarball(
        makeTarball([{ name: "package/a", content: "x".repeat(4096) }]),
        dest(),
        { ...TAR_LIMITS, maxUnpackedBytes: 1024 },
      ),
    ).toThrow(/unpacks to more than 1024 bytes/);
  });

  it("refuses a duplicate entry instead of overwriting", () => {
    expect(() =>
      unpackTarball(
        makeTarball([
          { name: "package/a", content: "1" },
          { name: "package/a", content: "2" },
        ]),
        dest(),
      ),
    ).toThrow(/collides/);
  });

  it("refuses bytes that are not gzip", () => {
    expect(() => unpackTarball(Buffer.from("not gzip"), dest())).toThrow(
      /not a gzip archive/,
    );
  });

  it("never creates a link", () => {
    const dir = dest();
    unpackTarball(makeTarball([{ name: "package/a", content: "1" }]), dir);
    expect(lstatSync(join(dir, "a")).isSymbolicLink()).toBe(false);
  });
});

/** A raw tar (no gzip) header block with a given type and name. */
function rawHeader(name: string, type: string, size: number): Buffer {
  const block = Buffer.alloc(512);
  block.write(name, 0, 100);
  block.write(`${size.toString(8).padStart(11, "0")}\0`, 124, 12);
  block.write(type, 156, 1);
  block.write("ustar\0", 257, 6);
  return block;
}

const pad = (body: Buffer) =>
  Buffer.concat([body, Buffer.alloc((512 - (body.length % 512)) % 512)]);
const gz = (...parts: Buffer[]) =>
  gzipSync(Buffer.concat([...parts, Buffer.alloc(1024)]));

describe("unpacking the extended headers npm emits", () => {
  it("reads a PAX path and a GNU long name", () => {
    const dir = dest();
    const long = `package/${"d/".repeat(60)}long.ttl`;
    const record = (key: string, value: string) => {
      const body = ` ${key}=${value}\n`;
      let length = body.length + 1;
      while (`${length}${body}`.length !== length) length += 1;
      return Buffer.from(`${length}${body}`);
    };
    const pax = record("path", long);
    const gnu = Buffer.from("package/gnu/name.ttl\0");
    unpackTarball(
      gz(
        rawHeader("pax", "x", pax.length),
        pad(pax),
        rawHeader("ignored", "0", 1),
        pad(Buffer.from("a")),
        rawHeader("././@LongLink", "L", gnu.length),
        pad(gnu),
        rawHeader("short", "0", 1),
        pad(Buffer.from("b")),
        rawHeader("glob", "g", 0),
      ),
      dir,
    );
    expect(
      readFileSync(join(dir, long.slice("package/".length)), "utf-8"),
    ).toBe("a");
    expect(readFileSync(join(dir, "gnu/name.ttl"), "utf-8")).toBe("b");
  });

  it("refuses a device entry, a malformed size and a truncated archive", () => {
    expect(() =>
      unpackTarball(gz(rawHeader("package/dev", "3", 0)), dest()),
    ).toThrow(/not a plain file/);
    const bad = rawHeader("package/x", "0", 0);
    bad.write("zz", 124, 2);
    expect(() => unpackTarball(gz(bad), dest())).toThrow(/malformed number/);
    expect(() =>
      unpackTarball(gzipSync(rawHeader("package/x", "0", 4096)), dest()),
    ).toThrow(/ends in the middle/);
  });

  it("refuses too many entries and an oversized archive", () => {
    const entries = Array.from({ length: 3 }, (_, i) => ({
      name: `package/${i}`,
      content: "x",
    }));
    expect(() =>
      unpackTarball(makeTarball(entries), dest(), {
        ...TAR_LIMITS,
        maxEntries: 2,
      }),
    ).toThrow(/more than 2 entries/);
    expect(() =>
      unpackTarball(makeTarball(entries), dest(), {
        ...TAR_LIMITS,
        maxCompressedBytes: 10,
      }),
    ).toThrow(/over 10 bytes/);
  });
});
