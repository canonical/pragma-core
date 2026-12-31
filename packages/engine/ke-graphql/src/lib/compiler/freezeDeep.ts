import type { DeepReadonly } from "./types.js";

/**
 * Freeze a tree of plain data: the value, and every object and array it
 * holds. A write to any part of it then throws.
 *
 * @note Impure — freezes the value in place; the value returned is the one
 * given.
 */
export default function freezeDeep<T>(value: T): DeepReadonly<T> {
  if (typeof value === "object" && value !== null) {
    Object.freeze(value);
    for (const member of Object.values(value)) freezeDeep(member);
  }
  return value as DeepReadonly<T>;
}
