/**
 * Read a package's entry for `import` from its manifest: the root of its
 * `exports` (a string, or conditions of which the first of `import`, `node`
 * and `default` is taken, nested), else its `module` or `main`, else
 * `index.js`.
 *
 * @param manifest - The parsed `package.json`.
 * @returns The entry, relative to the package's root.
 */
export default function readImportEntry(
  manifest: Record<string, unknown>,
): string {
  let entry: unknown = manifest.exports;
  if (typeof entry === "object" && entry !== null && "." in entry) {
    entry = (entry as Record<string, unknown>)["."];
  }
  // A conditions object: the first of `import`, `node` and `default`, nested.
  while (typeof entry === "object" && entry !== null) {
    const conditions = entry as Record<string, unknown>;
    entry = conditions.import ?? conditions.node ?? conditions.default;
  }
  if (typeof entry === "string") return entry;
  for (const field of [manifest.module, manifest.main]) {
    if (typeof field === "string") return field;
  }
  return "index.js";
}
