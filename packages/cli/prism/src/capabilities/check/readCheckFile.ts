import { constants } from "node:fs";
import { open, readlink, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";
import { CHECK_RULES } from "./constants.js";
import type { CheckFileRead } from "./types.js";

/** Whether `path` sits at or inside `root` (both real, absolute paths). */
const isInside = (root: string, path: string): boolean => {
  const rel = relative(root, path);
  return !(rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel));
};

/** Name the file an open descriptor is, as the system names it. */
const readDescriptorPath = (fd: number): Promise<string> =>
  readlink(`/proc/self/fd/${fd}`);

/**
 * Read the real path of an open file. Where the system names an open
 * descriptor's file (`/proc/self/fd`, on Linux), that name is the file
 * actually opened. Elsewhere (macOS among them) the path is resolved again
 * and accepted only when it is the same file, device and inode, as the
 * descriptor: a narrower guard, since a swap between the open and that
 * second look is not seen.
 */
async function readRealPath(
  fd: number,
  path: string,
  opened: { readonly dev: number; readonly ino: number },
  readPath: (fd: number) => Promise<string>,
): Promise<string | undefined> {
  try {
    return await readPath(fd);
  } catch {
    const resolved = await realpath(path);
    const now = await stat(resolved);
    return now.dev === opened.dev && now.ino === opened.ino
      ? resolved
      : undefined;
  }
}

/**
 * Read one file a declared check is handed, safely against a file or folder
 * swapped for a link after the path was checked. The file is opened without
 * following a link in its last segment and without blocking (a pipe never
 * hangs the read), and the OPEN DESCRIPTOR is then verified: it must be a
 * regular file, its real path must lie inside the workspace, and it must be
 * no larger than `maxBytes`. Only then is it read, and never past the size
 * it had when verified. What cannot be verified is a hard link to a file outside the
 * workspace: it is the same file as its outside name, so nothing on the
 * descriptor tells them apart.
 *
 * @param path - The file's absolute path.
 * @param root - The workspace's real, absolute path.
 * @param maxBytes - The largest file read.
 * @param readPath - Names the file an open descriptor is; replaced in tests
 *   to take the path systems without `/proc` take.
 * @returns The text, or the rule and message saying why it was not read.
 * @note Impure — opens and reads the file.
 */
export default async function readCheckFile(
  path: string,
  root: string,
  maxBytes: number,
  readPath: (fd: number) => Promise<string> = readDescriptorPath,
): Promise<CheckFileRead> {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    return code === "ELOOP"
      ? {
          rule: CHECK_RULES.outside,
          message: "is a link, which is not followed",
        }
      : { rule: CHECK_RULES.unreadable, message: `cannot be opened (${code})` };
  }
  try {
    const opened = await handle.stat();
    if (!opened.isFile()) {
      return { rule: CHECK_RULES.notRegular, message: "is not a regular file" };
    }
    const real = await readRealPath(handle.fd, path, opened, readPath);
    if (real === undefined || !isInside(root, real)) {
      return {
        rule: CHECK_RULES.outside,
        message: "resolves outside the workspace",
      };
    }
    if (opened.size > maxBytes) {
      return {
        rule: CHECK_RULES.tooLarge,
        message: `is larger than ${maxBytes} bytes, and was not read`,
      };
    }
    // Read no more than the size verified above, even if the file grows.
    const buffer = Buffer.alloc(opened.size);
    const { bytesRead } = await handle.read(buffer, 0, opened.size, 0);
    return { text: buffer.toString("utf8", 0, bytesRead) };
  } finally {
    await handle.close();
  }
}
