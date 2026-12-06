/**
 * Unpack an npm tarball (a gzipped tar) into a folder, safely.
 *
 * Written here rather than handed to a tar program, so that what an archive
 * may do is exactly what this file allows:
 *
 * - only plain files and folders are written; a symbolic link, a hard link, a
 *   device or a FIFO refuses the whole archive;
 * - every path is checked before anything is written: no absolute path, no
 *   `..` segment, no backslash or NUL, and the joined path must stay inside
 *   the destination;
 * - the first path segment (npm's `package/`) is dropped;
 * - sizes are bounded: the compressed archive, the unpacked bytes (enforced
 *   while gunzipping), each entry, and the number of entries;
 * - files are written with mode 0644 and folders 0755 whatever the archive
 *   says, so nothing unpacked is executable.
 *
 * It reads ustar headers, PAX extended headers (`path`, `size`) and GNU long
 * names, which together are what npm and its peers emit.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, posix, resolve, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import { PragmaError } from "../../kernel/error/index.js";

/** The bounds an archive is unpacked under. */
export interface TarLimits {
  readonly maxCompressedBytes: number;
  readonly maxUnpackedBytes: number;
  readonly maxEntryBytes: number;
  readonly maxEntries: number;
}

/** The bounds every npm tarball is unpacked under. */
export const TAR_LIMITS: TarLimits = {
  maxCompressedBytes: 64 * 1024 * 1024,
  maxUnpackedBytes: 256 * 1024 * 1024,
  maxEntryBytes: 32 * 1024 * 1024,
  maxEntries: 20_000,
};

const BLOCK = 512;

/** Throw the error a refused archive raises. */
function refuse(message: string): never {
  throw PragmaError.configError(`The package archive is refused: ${message}.`);
}

/** Read a NUL-terminated string field. */
function field(header: Buffer, offset: number, length: number): string {
  const raw = header.subarray(offset, offset + length);
  const end = raw.indexOf(0);
  return raw.subarray(0, end === -1 ? length : end).toString("utf-8");
}

/** Read a numeric field: octal text, or base-256 when the high bit is set. */
function numeric(header: Buffer, offset: number, length: number): number {
  const raw = header.subarray(offset, offset + length);
  if (((raw[0] ?? 0) & 0x80) !== 0) {
    let value = (raw[0] ?? 0) & 0x7f;
    for (let i = 1; i < raw.length; i++) value = value * 256 + (raw[i] ?? 0);
    return value;
  }
  const text = field(header, offset, length).trim();
  if (text === "") return 0;
  if (!/^[0-7]+$/.test(text)) refuse("a header holds a malformed number");
  return Number.parseInt(text, 8);
}

/** Parse PAX extended-header records (`<len> <key>=<value>\n`). */
function paxRecords(body: Buffer): Map<string, string> {
  const records = new Map<string, string>();
  let at = 0;
  while (at < body.length) {
    const space = body.indexOf(0x20, at);
    if (space === -1) break;
    const length = Number.parseInt(body.subarray(at, space).toString(), 10);
    if (!Number.isInteger(length) || length <= 0 || at + length > body.length) {
      refuse("a PAX header is malformed");
    }
    const record = body.subarray(space + 1, at + length - 1).toString("utf-8");
    const eq = record.indexOf("=");
    if (eq !== -1) records.set(record.slice(0, eq), record.slice(eq + 1));
    at += length;
  }
  return records;
}

/**
 * The checked, relative path an entry is written to, or `undefined` for the
 * top-level folder itself.
 */
function entryPath(name: string): string | undefined {
  if (name.includes("\0") || name.includes("\\")) {
    refuse(`the entry "${name}" holds a NUL or a backslash`);
  }
  if (posix.isAbsolute(name)) refuse(`the entry "${name}" is an absolute path`);
  const segments = name.split("/").filter((s) => s !== "" && s !== ".");
  if (segments.includes(".."))
    refuse(`the entry "${name}" climbs out with ".."`);
  const rest = segments.slice(1);
  return rest.length === 0 ? undefined : rest.join("/");
}

/**
 * Unpack a gzipped tarball into `dest`, which must exist and be empty.
 *
 * @param gzipped - The archive's bytes.
 * @param dest - The destination folder.
 * @param limits - The size bounds.
 * @returns How many files were written.
 * @throws PragmaError CONFIG_ERROR on anything the rules refuse.
 * @note Impure — writes under `dest`.
 */
export function unpackTarball(
  gzipped: Buffer,
  dest: string,
  limits: TarLimits = TAR_LIMITS,
): number {
  if (gzipped.length > limits.maxCompressedBytes) {
    refuse(`it is over ${limits.maxCompressedBytes} bytes`);
  }
  let tar: Buffer;
  try {
    tar = gunzipSync(gzipped, { maxOutputLength: limits.maxUnpackedBytes });
  } catch (error) {
    refuse(
      error instanceof RangeError
        ? `it unpacks to more than ${limits.maxUnpackedBytes} bytes`
        : "it is not a gzip archive",
    );
  }
  const root = resolve(dest);
  let at = 0;
  let entries = 0;
  let files = 0;
  let pax = new Map<string, string>();
  let longName: string | undefined;
  while (at + BLOCK <= tar.length) {
    const header = tar.subarray(at, at + BLOCK);
    if (header.every((byte) => byte === 0)) break;
    entries += 1;
    if (entries > limits.maxEntries)
      refuse(`it holds more than ${limits.maxEntries} entries`);
    const type = String.fromCharCode(header[156] ?? 0);
    const paxSize = pax.get("size");
    if (paxSize !== undefined && !/^\d+$/.test(paxSize)) {
      refuse("a PAX header holds a malformed size");
    }
    const size =
      paxSize === undefined ? numeric(header, 124, 12) : Number(paxSize);
    if (!Number.isSafeInteger(size) || size < 0)
      refuse("an entry has an invalid size");
    if (size > limits.maxEntryBytes) {
      refuse(
        `an entry is ${size} bytes, over the ${limits.maxEntryBytes}-byte limit`,
      );
    }
    const bodyStart = at + BLOCK;
    const bodyEnd = bodyStart + size;
    if (bodyEnd > tar.length) refuse("it ends in the middle of an entry");
    const body = tar.subarray(bodyStart, bodyEnd);
    at = bodyStart + Math.ceil(size / BLOCK) * BLOCK;

    if (type === "x") {
      pax = paxRecords(body);
      continue;
    }
    if (type === "g") continue;
    if (type === "L") {
      longName = field(body, 0, body.length);
      continue;
    }
    const prefix = field(header, 345, 155);
    const plain = field(header, 0, 100);
    const name =
      pax.get("path") ??
      longName ??
      (prefix === "" ? plain : `${prefix}/${plain}`);
    pax = new Map();
    longName = undefined;

    if (type === "1" || type === "2") {
      refuse(
        `the entry "${name}" is a ${type === "1" ? "hard" : "symbolic"} link`,
      );
    }
    if (type !== "0" && type !== "\0" && type !== "5" && type !== "7") {
      refuse(`the entry "${name}" is not a plain file or folder`);
    }
    const relative = entryPath(name);
    if (relative === undefined) continue;
    const target = resolve(root, relative);
    if (!target.startsWith(`${root}${sep}`)) {
      refuse(`the entry "${name}" lands outside the package`);
    }
    if (type === "5") {
      try {
        mkdirSync(target, { recursive: true, mode: 0o755 });
      } catch {
        refuse(`the folder "${name}" collides with another entry`);
      }
      continue;
    }
    try {
      mkdirSync(dirname(target), { recursive: true, mode: 0o755 });
      // `wx` never writes through an existing path, so a name repeated in the
      // archive cannot overwrite (or write through) what an earlier entry made.
      writeFileSync(target, body, { mode: 0o644, flag: "wx" });
    } catch {
      refuse(`the entry "${name}" collides with another entry`);
    }
    files += 1;
  }
  return files;
}
