/**
 * Compare two strings in code-point order, for a sort: negative when `a`
 * comes first, positive when `b` does, zero when they are equal.
 *
 * JavaScript's `<` and `Array.prototype.sort` compare UTF-16 code units,
 * which put a character beyond U+FFFF (stored as a surrogate pair from
 * U+D800) before one from U+E000 to U+FFFF. Code-point order puts it after,
 * as the store's own ordering and the contract's lists do. Pure.
 *
 * `@canonical/ke-graphql` and `@canonical/prism-graph-example` each hold this
 * identical copy, not a shared one: the example is written without the engine
 * and the engine depends on no provider.
 */
export default function compareCodePoints(a: string, b: string): number {
  let index = 0;
  while (index < a.length && index < b.length) {
    const left = a.codePointAt(index) as number;
    const right = b.codePointAt(index) as number;
    if (left !== right) {
      return left - right;
    }
    index += left > 0xffff ? 2 : 1;
  }
  return a.length - b.length;
}
