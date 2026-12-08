import checkRelativeDirectory from "./checkRelativeDirectory.js";

/**
 * The directory a playground is created in. Its last segment, lowercased,
 * becomes the package name, so the segment rule also keeps it a valid npm
 * name.
 *
 * @param value - The directory as given.
 * @returns `true`, or why the directory is refused.
 */
export default function validatePlaygroundPath(value: unknown): true | string {
  return checkRelativeDirectory(
    value,
    "Playground directory",
    "my-playground or prototypes/navigation",
  );
}
