import checkRelativeDirectory from "./checkRelativeDirectory.js";

/**
 * The directory a desk is created in. A segment may start with a digit and
 * hold dots, so a desk can take a numbered name such as `03.desk`, the way a
 * folder of numbered records names its parts. The name is used as given.
 *
 * @param value - The directory as given.
 * @returns `true`, or why the directory is refused.
 */
export default function validateDeskPath(value: unknown): true | string {
  return checkRelativeDirectory(
    value,
    "Desk directory",
    "desk, docs/desk or exhibits/03.desk",
    {
      pattern: /^[A-Za-z0-9][A-Za-z0-9.-]*$/,
      description:
        "start with a letter or a digit and use only letters, digits, dots, and hyphens",
    },
  );
}
