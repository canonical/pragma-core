/**
 * Build gzipped tarballs in memory, entry by entry, for the archive tests —
 * including the entries a well-behaved packer never writes.
 */

import { gzipSync } from "node:zlib";

/** One archive entry. */
export interface TarEntry {
  readonly name: string;
  /** `0` file (default), `5` folder, `1` hard link, `2` symbolic link. */
  readonly type?: "0" | "1" | "2" | "5";
  readonly content?: string;
  readonly linkname?: string;
  /** A size to declare in the header instead of the content's. */
  readonly declaredSize?: number;
}

/** Write a field of `length` bytes at `offset`. */
function put(
  header: Buffer,
  offset: number,
  length: number,
  value: string,
): void {
  header.write(value.slice(0, length), offset, length, "utf-8");
}

/** One ustar header block. */
function header(entry: TarEntry, size: number): Buffer {
  const block = Buffer.alloc(512);
  put(block, 0, 100, entry.name);
  put(block, 100, 8, "0000644\0");
  put(block, 108, 8, "0000000\0");
  put(block, 116, 8, "0000000\0");
  put(block, 124, 12, `${size.toString(8).padStart(11, "0")}\0`);
  put(block, 136, 12, "00000000000\0");
  block.fill(0x20, 148, 156);
  put(block, 156, 1, entry.type ?? "0");
  put(block, 157, 100, entry.linkname ?? "");
  put(block, 257, 6, "ustar\0");
  put(block, 263, 2, "00");
  let sum = 0;
  for (const byte of block) sum += byte;
  put(block, 148, 8, `${sum.toString(8).padStart(6, "0")}\0 `);
  return block;
}

/**
 * A gzipped tarball of the given entries.
 *
 * @param entries - The entries, in order.
 * @returns The `.tgz` bytes.
 */
export function makeTarball(entries: readonly TarEntry[]): Buffer {
  const blocks: Buffer[] = [];
  for (const entry of entries) {
    const body = Buffer.from(entry.content ?? "");
    blocks.push(header(entry, entry.declaredSize ?? body.length));
    if (body.length > 0) {
      blocks.push(body, Buffer.alloc((512 - (body.length % 512)) % 512));
    }
  }
  blocks.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(blocks));
}
