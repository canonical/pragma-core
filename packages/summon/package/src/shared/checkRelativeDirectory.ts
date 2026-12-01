/**
 * A directory a generator writes a whole tree under: relative and free of
 * `..`, so it stays inside the working directory, and made of segments the
 * caller's rule accepts.
 */

/** What a segment must look like, and how the messages describe it. */
export interface SegmentRule {
  pattern: RegExp;
  description: string;
}

/** Starts with a letter; letters, digits and hyphens. A name npm also accepts. */
export const NAME_SEGMENT: SegmentRule = {
  pattern: /^[A-Za-z][A-Za-z0-9-]*$/,
  description: "start with a letter and use only letters, digits, and hyphens",
};

/**
 * Check a directory a generator is asked to create.
 *
 * @param value - The directory as given.
 * @param label - What the directory is, as the messages name it ("Playground directory").
 * @param example - Directories that would pass, for the messages.
 * @param rule - What each segment must look like.
 * @returns `true`, or why the directory is refused.
 */
export default function checkRelativeDirectory(
  value: unknown,
  label: string,
  example: string,
  rule: SegmentRule = NAME_SEGMENT,
): true | string {
  if (typeof value !== "string" || value.trim() === "") {
    return `${label} is required (for example ${example})`;
  }
  const trimmed = value.trim();
  if (trimmed.startsWith("/") || /^[A-Za-z]:[\\/]/.test(trimmed)) {
    return `${label} must be a relative path, not absolute`;
  }
  const segments = trimmed.replace(/\\/g, "/").replace(/\/+$/, "").split("/");
  if (segments.some((segment) => segment === "..")) {
    return `${label} must not contain ".."`;
  }
  for (const segment of segments) {
    if (!rule.pattern.test(segment)) {
      return `${label} segment "${segment}" must ${rule.description} (for example ${example})`;
    }
  }
  return true;
}
