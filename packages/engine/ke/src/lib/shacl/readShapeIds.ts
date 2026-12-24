import compilePath from "./compilePath.js";
import { SH } from "./constants.js";
import digestSha256 from "./digestSha256.js";
import formatTerm from "./formatTerm.js";
import readList from "./readList.js";
import type { GraphIndex, ShapeModel, ShapesModel } from "./types.js";

/** The stem of a blank-node shape's identity; a digest follows. */
export const SHAPE_ID = "urn:ke:shape:";

const byString = (a: string, b: string) => Number(a > b) - Number(a < b);

/**
 * The stable identity of every shape of a model: a named shape's IRI, and
 * for a blank-node shape `urn:ke:shape:<digest>`, the first 32 hexadecimal
 * digits of a SHA-256 digest of its parents'
 * identities, its path, its targets and its constraints (component and
 * parameters, an RDF list read as its members, a blank node written as
 * `_`), its messages, severity, deactivation and presentation hints, each
 * sorted, so the identity does not depend on blank-node labels or on the
 * order of triples, and changes when what the shape says changes. Blank
 * shapes that say exactly the same thing in the same place share a digest
 * and are numbered; being identical, which is which is not observable.
 *
 * @throws When there is a blank-node shape and the platform has no
 * `crypto.subtle` (see `digestSha256`).
 */
export default async function readShapeIds(
  graph: GraphIndex,
  model: ShapesModel,
): Promise<Map<string, string>> {
  const parents = new Map<string, string[]>();
  for (const shape of model.values()) {
    for (const child of shape.properties) {
      parents.set(child, [...(parents.get(child) ?? []), shape.key]);
    }
  }
  const spell = (term: Parameters<typeof formatTerm>[0]): string =>
    term.termType === "BlankNode" ? "_" : formatTerm(term);
  const digests = new Map<string, string>();
  // A digest is kept once computed, as a shape is reached both by itself and
  // as the parent of others.
  const digestOf = async (
    shape: ShapeModel,
    seen: string[],
  ): Promise<string> => {
    const known = digests.get(shape.key);
    if (known) return known;
    if (shape.term.termType === "NamedNode") return shape.term.value;
    const parentIds: string[] = [];
    const unseen = (parents.get(shape.key) ?? []).filter(
      (key) => !seen.includes(key),
    );
    for (const key of unseen) {
      parentIds.push(
        await digestOf(model.get(key) as ShapeModel, [...seen, shape.key]),
      );
    }
    parentIds.sort(byString);
    const constraints = shape.constraints
      .map((constraint) =>
        [
          constraint.component,
          constraint.severity,
          constraint.messages.map(spell).sort(byString).join(" "),
          ...constraint.triples
            .map(
              ({ predicate, object }) =>
                `${predicate} ${(readList(graph, object) ?? [object]).map(spell).join(" ")}`,
            )
            .sort(byString),
        ].join("\u0001"),
      )
      .sort(byString);
    const targets = shape.targets
      .map((target) => {
        switch (target.kind) {
          case "node":
            return `node ${spell(target.node)}`;
          case "class":
            return `class ${target.class}`;
          case "subjectsOf":
          case "objectsOf":
            return `${target.kind} ${target.predicate}`;
          default:
            return `${target.kind} ${target.shape.startsWith("_:") ? "_" : target.shape}`;
        }
      })
      .sort(byString);
    // What the shape says besides its constraints: its messages, severity,
    // deactivation and presentation hints. A change to any of them is a
    // change of identity.
    const said = [
      "message",
      "severity",
      "deactivated",
      "name",
      "description",
      "order",
      "group",
      "defaultValue",
    ]
      .map(
        (name) =>
          `${name} ${graph
            .findObjects(shape.term, `${SH}${name}`)
            .map(spell)
            .sort(byString)
            .join(" ")}`,
      )
      .join("\u0003");
    const digest = (
      await digestSha256(
        [
          parentIds.join(" "),
          shape.path ? compilePath(shape.path) : "",
          targets.join(" "),
          constraints.join("\u0002"),
          said,
        ].join("\u0000"),
      )
    ).slice(0, 32);
    const id = `${SHAPE_ID}${digest}`;
    digests.set(shape.key, id);
    return id;
  };
  const ids = new Map<string, string>();
  const repeats = new Map<string, number>();
  for (const key of [...model.keys()].sort(byString)) {
    const id = await digestOf(model.get(key) as ShapeModel, []);
    const repeat = repeats.get(id) ?? 0;
    repeats.set(id, repeat + 1);
    ids.set(key, repeat === 0 ? id : `${id}-${repeat}`);
  }
  return ids;
}
