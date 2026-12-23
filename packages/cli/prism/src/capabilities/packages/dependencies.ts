/**
 * Dependencies between packages: declared, checked, never fetched.
 *
 * A package's `dependencies` name other packages and the versions it works
 * with. They are resolved from the packages the project already has — nothing
 * is fetched to satisfy one, and there is no solver choosing versions. So a
 * set of packages is valid when, for every package:
 *
 * - each dependency is another package in the set (a pack the configuration
 *   declares has no manifest and no version, so it does not count);
 * - that package's version satisfies the declared range;
 * - and following dependencies never leads back to where it started.
 */

import { PragmaError } from "../../kernel/error/index.js";
import { satisfies } from "./range.js";

/** What the check reads of each package. */
export interface DependencyNode {
  readonly name: string;
  readonly version: string;
  readonly dependencies: Readonly<Record<string, string>>;
}

/**
 * Check a set of packages against each other.
 *
 * @param packages - Every package the scope will load.
 * @throws PragmaError CONFIG_ERROR listing every missing dependency, every
 *   version that does not satisfy its range, and the first cycle found.
 */
export function checkDependencies(packages: readonly DependencyNode[]): void {
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));
  const problems: string[] = [];
  for (const pkg of packages) {
    for (const [dep, range] of Object.entries(pkg.dependencies)) {
      const found = byName.get(dep);
      if (found === undefined) {
        problems.push(
          `${pkg.name} depends on ${dep} ${range}, which is not added`,
        );
      } else if (!satisfies(found.version, range)) {
        problems.push(
          `${pkg.name} depends on ${dep} ${range}, and ${dep} is ${found.version}`,
        );
      }
    }
  }
  const cycle = findCycle(byName);
  if (cycle !== undefined) {
    problems.push(`the dependencies form a cycle: ${cycle.join(" → ")}`);
  }
  if (problems.length > 0) {
    throw PragmaError.configError(
      `The packages do not fit together: ${problems.join("; ")}.`,
      {
        recovery: {
          message:
            "Add each missing dependency first, from its own source, at a version its dependents accept; a cycle is broken by removing one of its dependencies from a manifest.",
        },
      },
    );
  }
}

/**
 * The first dependency cycle, as the path that closes it.
 *
 * Iterative depth-first search over the present packages, so a long chain or a
 * cycle cannot overflow the stack.
 */
function findCycle(
  byName: ReadonlyMap<string, DependencyNode>,
): string[] | undefined {
  const done = new Set<string>();
  for (const start of [...byName.keys()].sort()) {
    if (done.has(start)) continue;
    const path: string[] = [];
    const onPath = new Set<string>();
    const stack: { name: string; next: string[] }[] = [];
    const enter = (name: string): void => {
      path.push(name);
      onPath.add(name);
      const deps = Object.keys(byName.get(name)?.dependencies ?? {})
        .filter((dep) => byName.has(dep))
        .sort();
      stack.push({ name, next: deps });
    };
    enter(start);
    while (stack.length > 0) {
      const top = stack[stack.length - 1] as { name: string; next: string[] };
      const dep = top.next.shift();
      if (dep === undefined) {
        stack.pop();
        path.pop();
        onPath.delete(top.name);
        done.add(top.name);
        continue;
      }
      if (onPath.has(dep)) return [...path.slice(path.indexOf(dep)), dep];
      if (!done.has(dep)) enter(dep);
    }
  }
  return undefined;
}

/**
 * The packages that depend on one package.
 *
 * @param name - The package.
 * @param packages - The set.
 * @returns The names of its dependents, sorted.
 */
export function dependentsOf(
  name: string,
  packages: readonly DependencyNode[],
): string[] {
  return packages
    .filter((pkg) => name in pkg.dependencies)
    .map((pkg) => pkg.name)
    .sort();
}
