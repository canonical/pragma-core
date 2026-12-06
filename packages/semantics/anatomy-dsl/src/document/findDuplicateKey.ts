import { type Document, isMap, isScalar, visit } from "yaml";

/**
 * Find the first key repeated within one mapping of a parsed document, in
 * time linear in the number of keys: each mapping's scalar keys go into a
 * set. The `yaml` package's own check compares every key with every other,
 * which a document with tens of thousands of keys makes take minutes.
 *
 * @param document - A document parsed with the package's key check off.
 * @returns The offset of the repeated key, or undefined.
 */
export default function findDuplicateKey(
  document: Document,
): number | undefined {
  let found: number | undefined;
  visit(document, {
    Map(_, map) {
      if (!isMap(map)) return;
      const seen = new Set<unknown>();
      for (const pair of map.items) {
        const key = isScalar(pair.key) ? pair.key.value : pair.key;
        if (seen.has(key)) {
          found = isScalar(pair.key) ? pair.key.range?.at(0) : undefined;
          return visit.BREAK;
        }
        seen.add(key);
      }
    },
  });
  return found;
}
