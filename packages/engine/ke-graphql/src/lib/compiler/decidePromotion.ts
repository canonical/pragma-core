/** What decides whether a generated singular field is non-null. */
export interface PromotionFacts {
  /** The schema serves a store created with `validation: "enforce"`. */
  validatedStore: boolean;
  /**
   * How the shapes on the class and its ancestors require a value (see
   * `ShapeSpec.requirement`); `"none"` when no shape at sh:Violation does.
   */
  requirement: "plain" | "defaulted" | "branch" | "none";
  /**
   * The field sits on a type an embedded value can take without being
   * validated as it: an untyped blank node is served as the field's range.
   */
  onEmbeddedType: boolean;
  /**
   * Why the shapes do not pin the value to a kind the field's resolver
   * always answers (the advice names what to add); undefined when they do.
   */
  unpinned: string | undefined;
}

/** The decision, with the reason when the field stays nullable. */
export type PromotionVerdict =
  | { nonNull: true }
  | { nonNull: false; reason: string };

/**
 * Decide whether a generated singular field is non-null. A field is
 * non-null only on a store that enforces its shapes, when a property shape
 * attached directly to the class (or an ancestor) requires a value with no
 * sh:defaultValue or sh:values to stand in for it, when the field's type is
 * not one an embedded value can take unvalidated, and when the shapes pin
 * the value to a kind the resolver always answers. Anything else keeps the
 * field nullable, and the reason says what is missing. Pure.
 *
 * Severity, deactivation, conditions, logical constraints, targets and
 * paths are settled before the facts are gathered: only a requirement at
 * sh:Violation, on an active and unconditional shape with a class target and
 * a one-predicate path, is ever a requirement here.
 */
export default function decidePromotion(
  facts: PromotionFacts,
): PromotionVerdict {
  if (!facts.validatedStore) {
    return {
      nonNull: false,
      reason: 'the store does not enforce its shapes (validation: "enforce")',
    };
  }
  switch (facts.requirement) {
    case "none":
      return {
        nonNull: false,
        reason: "no shape at sh:Violation requires a value",
      };
    case "branch":
      return {
        nonNull: false,
        reason:
          "only sh:or branches require a value; state sh:minCount 1 on a property shape of the node shape itself",
      };
    case "defaulted":
      return {
        nonNull: false,
        reason:
          "the shapes that require a value state sh:defaultValue or sh:values, which satisfy sh:minCount when the data has no value; the field serves no default",
      };
  }
  if (facts.onEmbeddedType) {
    return {
      nonNull: false,
      reason:
        "an embedded value with no rdf:type takes this type without being validated as it",
    };
  }
  if (facts.unpinned !== undefined) {
    return { nonNull: false, reason: facts.unpinned };
  }
  return { nonNull: true };
}
