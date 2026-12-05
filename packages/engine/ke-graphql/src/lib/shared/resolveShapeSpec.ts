import type { PropertyNode, ShapeSpec } from "./types.js";

/**
 * What the shapes say about a property on a class, as SHACL means it: every
 * shape on the class and on each of its ancestors applies together. The
 * conjunction takes the largest minimum, the smallest maximum and every
 * class; for each other fact and hint, the nearest class that states it
 * wins. A property is singular on the class when the conjunction's maximum
 * is 1, and a list otherwise, even where its default is singular: a shape
 * that bounds nothing allows many values. On the singular axis an explicit
 * tier (a custom mapping or `graphql:singular`) outranks the shapes; with
 * no shape at all the property's default cardinality holds.
 */
export default function resolveShapeSpec(
  property: PropertyNode,
  classUri: string,
  ancestors: readonly string[],
): ShapeSpec {
  const specs = [classUri, ...ancestors].flatMap((uri) => {
    const spec = property.classShapes.get(uri);
    return spec ? [spec] : [];
  });
  if (specs.length === 0) {
    return {
      singular: property.explicitSingular ?? property.functional,
      required: false,
      omit: false,
    };
  }
  const minCounts = specs.flatMap((spec) => spec.minCount ?? []);
  const maxCounts = specs.flatMap((spec) => spec.maxCount ?? []);
  const minCount = minCounts.length > 0 ? Math.max(...minCounts) : undefined;
  const maxCount = maxCounts.length > 0 ? Math.min(...maxCounts) : undefined;
  const classes = [...new Set(specs.flatMap((spec) => spec.classes ?? []))];
  const merged: ShapeSpec = Object.assign(
    {},
    ...[...specs].reverse(),
  ) as ShapeSpec;
  return {
    ...merged,
    singular: property.explicitSingular ?? maxCount === 1,
    required: (minCount ?? 0) >= 1,
    omit: maxCount === 0,
    ...(minCount === undefined ? {} : { minCount }),
    ...(maxCount === undefined ? {} : { maxCount }),
    ...(classes.length > 0 ? { classes } : {}),
  };
}
