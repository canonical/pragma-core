/** Separates a type name from an IRI in a typed entity key. */
const TYPE_SEPARATOR = "\u0000";

/**
 * The entity loader key that asks for `iri` served as the GraphQL type
 * `typeName` (an object type, an interface or a union): the loader answers
 * null unless the entity is an instance of that type's class, or of a
 * declared subclass of it. A bare IRI asks for the entity as any type, as
 * `node(id:)` and the report's `focus` do. Pure.
 */
export default function entityKey(typeName: string, iri: string): string {
  return `${typeName}${TYPE_SEPARATOR}${iri}`;
}

/** Split a loader key into the type asked for (undefined: any) and the IRI. Pure. */
export const readEntityKey = (
  key: string,
): { typeName: string | undefined; iri: string } => {
  const at = key.indexOf(TYPE_SEPARATOR);
  return at === -1
    ? { typeName: undefined, iri: key }
    : { typeName: key.slice(0, at), iri: key.slice(at + 1) };
};
