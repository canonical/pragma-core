/**
 * Text from a story or a pack is third-party data, and help and completion
 * print it to a terminal. A control character there can retitle the terminal
 * (an OSC sequence), move the cursor, or reorder what is shown (a bidi
 * override). This strips them: every C0 control but newline and tab, DEL,
 * every C1 control (ESC-introduced sequences lose their ESC), and the bidi
 * embedding, override and isolate marks.
 */

/** The characters {@link displaySafe} removes. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching them is the point.
const UNSAFE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F؜‎‏‪-‮⁦-⁩]/g;

/**
 * A string with its terminal control and bidi characters removed.
 *
 * @param text - Text that may hold control characters.
 * @returns The text, safe to print.
 */
export function displaySafe(text: string): string {
  return text.replace(UNSAFE, "");
}

/** The story fields shown in help, completion and catalogues. */
const DISPLAY_KEYS = new Set([
  "description",
  "toolDescription",
  "useWhen",
  "colophon",
  "label",
  "note",
  "summary",
]);

/**
 * A copy of a story-shaped value with every display field made safe; the
 * fields that run (queries, paths, names) are left exactly as declared.
 *
 * @param value - A story definition, or any part of one.
 * @returns The same shape, display text stripped.
 */
export function displaySafeFields<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => displaySafeFields(item)) as T;
  }
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [
      key,
      DISPLAY_KEYS.has(key) && typeof field === "string"
        ? displaySafe(field)
        : displaySafeFields(field),
    ]),
  ) as T;
}

/**
 * A copy of a command's data with every string made safe, for the formats a
 * terminal prints (plain and llm). JSON keeps the exact data: it escapes
 * control characters itself.
 *
 * @param value - A command's result data.
 * @returns The same shape, every string stripped.
 */
export function displaySafeData<T>(value: T): T {
  if (typeof value === "string") return displaySafe(value) as T;
  if (Array.isArray(value)) {
    return value.map((item) => displaySafeData(item)) as T;
  }
  if (
    value === null ||
    typeof value !== "object" ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => [key, displaySafeData(field)]),
  ) as T;
}
