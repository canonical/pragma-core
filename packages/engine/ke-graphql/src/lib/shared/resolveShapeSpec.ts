import type { PropertyNode, ShapeSpec } from "./types.js";

/**
 * What the shapes say about a property on a class, as SHACL means it: every
 * shape on the class and on each of its ancestors applies together. The
 * conjunction takes the largest minimum, the smallest maximum and every
 * class; for each other fact and hint, the nearest class that states it
 * wins. A maximum decides the singular axis: 1 makes the field singular,
 * more makes it a list. A shape that states no maximum leaves the
 * property's default cardinality as it is. On the singular axis an
 * explicit tier (a custom mapping or `graphql:singular`) outranks the
 * shapes. Only constraints at sh:Violation severity reach a spec, so a
 * warning or an info never changes a field.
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
  // The strongest requirement anywhere on the class or its ancestors.
  const requirement = (["plain", "defaulted", "branch"] as const).find((kind) =>
    specs.some((spec) => spec.requirement === kind),
  );
  const merged: ShapeSpec = Object.assign(
    {},
    ...[...specs].reverse(),
  ) as ShapeSpec;
  return {
    ...merged,
    singular:
      property.explicitSingular ??
      (maxCount === undefined ? property.functional : maxCount === 1),
    required: (minCount ?? 0) >= 1,
    ...(requirement === undefined ? {} : { requirement }),
    omit: maxCount === 0,
    ...(minCount === undefined ? {} : { minCount }),
    ...(maxCount === undefined ? {} : { maxCount }),
    ...(classes.length > 0 ? { classes } : {}),
  };
}
