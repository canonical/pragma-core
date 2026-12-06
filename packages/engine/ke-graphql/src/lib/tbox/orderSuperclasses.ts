import {
  type ClassNode,
  compareCodePoints,
  type OntologyIR,
} from "../shared/index.js";

/**
 * Every class a class descends from, nearest first: by the fewest subclass
 * steps between them, and at one distance by IRI in code-point order. Each
 * class is listed once, at its nearest distance, and the class itself never.
 * Only classes of the IR are listed and walked through, as the IR's own
 * `ancestors` are. Pure.
 */
export default function orderSuperclasses(
  ir: OntologyIR,
  node: ClassNode,
): ClassNode[] {
  const seen = new Set<string>([node.uri]);
  const ordered: ClassNode[] = [];
  let level: readonly ClassNode[] = [node];
  while (level.length > 0) {
    const next: string[] = [];
    for (const member of level) {
      for (const parent of member.superclasses) {
        if (!seen.has(parent) && ir.classes.has(parent)) {
          seen.add(parent);
          next.push(parent);
        }
      }
    }
    level = next
      .sort(compareCodePoints)
      .map((uri) => ir.classes.get(uri) as ClassNode);
    ordered.push(...level);
  }
  return ordered;
}
