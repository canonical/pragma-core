/**
 * One query selecting every field of every type a schema declares, walking
 * from its query root. A type already on the current path is not expanded
 * again — `__typename` stands in for it — so the walk ends, and every field
 * is still reached from somewhere. Required arguments come from a table keyed
 * by schema coordinate; every other argument is left to its default.
 *
 * Test infrastructure: excluded from the build and from coverage.
 */

import {
  type GraphQLSchema,
  getNamedType,
  isInterfaceType,
  isLeafType,
  isNonNullType,
  isObjectType,
} from "graphql";

export const selectEverything = (
  schema: GraphQLSchema,
  requiredArguments: Readonly<Record<string, string>>,
): { query: string; coordinates: Set<string> } => {
  const coordinates = new Set<string>();
  const selectType = (typeName: string, path: readonly string[]): string => {
    const type = schema.getType(typeName);
    if (
      path.includes(typeName) ||
      !(isObjectType(type) || isInterfaceType(type))
    ) {
      return "{ __typename }";
    }
    const fields = Object.values(type.getFields()).map((field) => {
      const coordinate = `${typeName}.${field.name}`;
      coordinates.add(coordinate);
      const required = field.args.some(
        (arg) => isNonNullType(arg.type) && arg.defaultValue === undefined,
      );
      const args = required ? (requiredArguments[coordinate] ?? "") : "";
      const named = getNamedType(field.type);
      return isLeafType(named)
        ? `${field.name}${args}`
        : `${field.name}${args} ${selectType(named.name, [...path, typeName])}`;
    });
    return `{ ${fields.join(" ")} }`;
  };
  return { query: selectType("Query", []), coordinates };
};

/** Every `Type.field` coordinate of the object and interface types a schema declares. */
export const listCoordinates = (schema: GraphQLSchema): string[] =>
  Object.values(schema.getTypeMap()).flatMap((type) =>
    !type.name.startsWith("__") && (isObjectType(type) || isInterfaceType(type))
      ? Object.keys(type.getFields()).map((field) => `${type.name}.${field}`)
      : [],
  );
