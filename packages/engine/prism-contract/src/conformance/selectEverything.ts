import {
  type GraphQLSchema,
  getNamedType,
  isInterfaceType,
  isLeafType,
  isNonNullType,
  isObjectType,
} from "graphql";

/**
 * One query selecting every field of every type `schema` declares, walking
 * from its query root. A type already on the current path is not expanded
 * again — `__typename` stands in for it — so the walk ends, and every field
 * is still reached from somewhere. Required arguments come from `required`,
 * by schema coordinate; every other argument is left to its default.
 */
export default function selectEverything(
  schema: GraphQLSchema,
  required: Readonly<Record<string, string>>,
): { query: string; coordinates: Set<string> } {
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
      const needs = field.args.some(
        (arg) => isNonNullType(arg.type) && arg.defaultValue === undefined,
      );
      const args = needs ? (required[coordinate] ?? "") : "";
      const named = getNamedType(field.type);
      return isLeafType(named)
        ? `${field.name}${args}`
        : `${field.name}${args} ${selectType(named.name, [...path, typeName])}`;
    });
    return `{ ${fields.join(" ")} }`;
  };
  return { query: selectType("Query", []), coordinates };
}
