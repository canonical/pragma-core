/**
 * The A009 message for a requirement stated the removed way (`graphql:nonNull`
 * on a property, or the `nonNullOverrides` option): what to write instead,
 * as the two lines of Turtle a shape takes. Pure.
 */
export default function removedNonNullMessage(
  stated: string,
  property: string,
): string {
  return `${stated} is removed: a requirement is a SHACL shape, and a store created with validation: "enforce" makes a required field non-null. Write it on the property's class instead:
  ex:YourClassShape sh:targetClass <YourClass> ;
    sh:property [ sh:path ${property} ; sh:minCount 1 ] .`;
}
