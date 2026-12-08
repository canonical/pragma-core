import {
  type ClassNode,
  getLocalName,
  type OntologyIR,
  type RawShapeGroup,
  resolveShapeSpec,
} from "../shared/index.js";

/** Sorts last: MAX_VALUE, not Infinity, keeps differences finite. */
const LAST = Number.MAX_VALUE;

/** The identity prefix the knowledge engine gives a blank property group. */
const BLANK_GROUP = "urn:ke:group:";

/** A group with no sh:order: after every ordered group, before no group. */
const UNORDERED = 1e300;

/**
 * A class's properties in the order a form or a card shows them: grouped
 * fields first, by the group's `sh:order` (unordered groups after ordered
 * ones), then by the group's IRI (a blank group, known by a digest of
 * what it says, after named ones, by its labels then that digest); within a group, and among the ungrouped
 * fields that follow, by the field's `sh:order` (unordered after ordered),
 * then by the property's local name, then its IRI. Annotation properties
 * are left out; a property the IR does not know sorts as unordered. A field's group and order are the winning shape's
 * (violation-severity shapes before others, then the lower `sh:order`
 * compared as a number, then the shape's identity), so the order is total and
 * the same on every compile. Pure.
 */
export default function orderClassFields(
  ir: OntologyIR,
  node: ClassNode,
): string[] {
  const groups = new Map(
    ir.extraction.shapeGroups.map((group) => [group.uri, group]),
  );
  const keyOf = (uri: string): [number, string, number, string] => {
    const property = ir.properties.get(uri);
    const spec = property
      ? resolveShapeSpec(property, node.uri, node.ancestors)
      : undefined;
    const group = spec?.group;
    const known = group === undefined ? undefined : groups.get(group);
    return [
      group === undefined ? LAST : (known?.order ?? UNORDERED),
      // Named groups by IRI; a blank group (known by its digest) after them,
      // by its labels, then its identity: nothing load-local decides.
      group?.startsWith(BLANK_GROUP)
        ? // Every group a field names is among the extraction's groups.
          `\uffff${(known as RawShapeGroup).labels.map(([text, lang]) => `${text}@${lang}`).join(" ")}\u0000${group}`
        : (group ?? ""),
      spec?.order ?? LAST,
      `${getLocalName(uri)}\u0000${uri}`,
    ];
  };
  const keys = new Map(
    node.allProperties
      .filter((uri) => !(ir.properties.get(uri)?.isAnnotation ?? false))
      .map((uri) => [uri, keyOf(uri)] as const),
  );
  return [...keys.keys()].sort((a, b) => {
    const [ga, gia, oa, na] = keys.get(a) as [number, string, number, string];
    const [gb, gib, ob, nb] = keys.get(b) as [number, string, number, string];
    return (
      ga - gb ||
      Number(gia > gib) - Number(gia < gib) ||
      oa - ob ||
      Number(na > nb) - Number(na < nb)
    );
  });
}
