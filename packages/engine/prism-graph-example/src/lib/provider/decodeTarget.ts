/**
 * A link target with its percent-escapes read, or as written when an escape
 * is broken.
 */
export default function decodeTarget(target: string): string {
  try {
    return decodeURIComponent(target);
  } catch {
    return target;
  }
}
