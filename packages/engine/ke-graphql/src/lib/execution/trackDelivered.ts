// =============================================================================
// What an incremental execution has delivered so far, readable at any path.
//
// graphql's own objects are never changed: what arrives later is kept in a
// small tree beside them, one node for each place that gained something.
// Reading a place copies only the containers that gained something below it,
// so an object handed out stays as it was, and the cost of a read is that of
// the place read, not of the whole result.
// =============================================================================

import type { ResultPath } from "./types.js";

/** What was added at one place of the result, beside graphql's own value. */
interface Additions {
  /** The fields of an object, or the items of a list, that arrived later. */
  members: Map<string | number, unknown>;
  /** What was added below a member, by its key. */
  below: Map<string | number, Additions>;
  /** The fields left out of what is read. */
  withheld: Set<string>;
}

/** The data an incremental execution has delivered so far. */
interface Delivered {
  /** Adds the fields of a deferred fragment to the object at `path`. */
  addFields(path: ResultPath, fields: Record<string, unknown>): void;
  /** Appends to the list at `path`; returns the index of the first item. */
  appendItems(path: ResultPath, items: ReadonlyArray<unknown>): number;
  /**
   * Leaves the field that an error emptied out of every later read. The error
   * empties the first null along its path, which is above the failed field
   * when that one cannot be null. A list item is never left out: the items
   * after it would change places.
   */
  withholdFailed(errorPath: ResultPath): void;
  /** The object at `path` with all that arrived in it, or null. */
  readObject(path: ResultPath): Record<string, unknown> | null;
}

const createAdditions = (): Additions => ({
  members: new Map(),
  below: new Map(),
  withheld: new Set(),
});

const isContainer = (
  value: unknown,
): value is Record<string | number, unknown> =>
  typeof value === "object" && value !== null;

/** `value` with what was added to it and below it, `value` itself when nothing was. */
const assemble = (
  value: unknown,
  additions: Additions | undefined,
): unknown => {
  if (additions === undefined || !isContainer(value)) {
    return value;
  }
  // An object without a prototype, as graphql builds its own: a response key
  // named `__proto__` is then a member like any other.
  const copy = (
    Array.isArray(value)
      ? [...value]
      : Object.assign(Object.create(null), value)
  ) as Record<string | number, unknown>;
  for (const [key, member] of additions.members) {
    copy[key] = member;
  }
  for (const [key, deeper] of additions.below) {
    copy[key] = assemble(copy[key], deeper);
  }
  for (const key of additions.withheld) {
    delete copy[key];
  }
  return copy;
};

/**
 * Starts from the data of the initial result, and returns the object that
 * keeps what is delivered after it. That object changes with each call of
 * `addFields`, `appendItems` and `withholdFailed`; every later `readObject`
 * answers with them.
 *
 * Neither `data` nor anything handed in later is changed, and an object that
 * `readObject` answered stays as it was. A read copies only what gained
 * something at or below its path and shares the rest, so its cost is that of
 * the place read, not of the whole result.
 */
export default function trackDelivered(data: unknown): Delivered {
  const root = createAdditions();

  const find = (
    path: ResultPath,
  ): { value: unknown; additions: Additions | undefined } => {
    let value = data;
    let additions: Additions | undefined = root;
    for (const key of path) {
      if (additions?.members.has(key)) {
        value = additions.members.get(key);
      } else {
        value = isContainer(value) ? value[key] : undefined;
      }
      additions = additions?.below.get(key);
    }
    return { value, additions };
  };

  const ensureAdditions = (path: ResultPath): Additions => {
    let additions = root;
    for (const key of path) {
      let deeper = additions.below.get(key);
      if (deeper === undefined) {
        deeper = createAdditions();
        additions.below.set(key, deeper);
      }
      additions = deeper;
    }
    return additions;
  };

  return {
    addFields(path, fields) {
      const { members } = ensureAdditions(path);
      for (const [key, field] of Object.entries(fields)) {
        members.set(key, field);
      }
    },

    appendItems(path, items) {
      const { value } = find(path);
      const { members } = ensureAdditions(path);
      const first = (Array.isArray(value) ? value.length : 0) + members.size;
      for (const [offset, item] of items.entries()) {
        members.set(first + offset, item);
      }
      return first;
    },

    withholdFailed(errorPath) {
      const depth = errorPath.findIndex(
        (_, index) => find(errorPath.slice(0, index + 1)).value === null,
      );
      if (depth === -1) {
        return;
      }
      const key = errorPath.at(depth);
      if (typeof key === "string") {
        ensureAdditions(errorPath.slice(0, depth)).withheld.add(key);
      }
    },

    readObject(path) {
      const { value, additions } = find(path);
      return isContainer(value) && !Array.isArray(value)
        ? (assemble(value, additions) as Record<string, unknown>)
        : null;
    },
  };
}
