/**
 * Compare two strings in code-point order, for a sort: negative when `a`
 * comes first, positive when `b` does, zero when they are equal.
 *
 * JavaScript's `<` compares UTF-16 code units, which put a character beyond
 * U+FFFF (a surrogate pair, from U+D800) before one from U+E000 to U+FFFF;
 * the contract's orders are by code point, which puts it after.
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
