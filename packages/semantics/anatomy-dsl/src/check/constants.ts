/** What the command prints when it is called without a command or a file. */
export const USAGE = "Usage: anatomy-dsl check <file...>  (- reads stdin)";

/** The file argument that stands for standard input. */
export const STDIN_ARGUMENT = "-";

/** How standard input is named in the command's output. */
export const STDIN_LABEL = "<stdin>";

/** The ids of the rules a finding can name, beside each `value.<rule>`. */
export const RULE_IDS = {
  /** The text is not well-formed YAML. */
  syntax: "yaml.syntax",
  /** The YAML is not shaped as an anatomy document. */
  document: "anatomy.document",
} as const;
