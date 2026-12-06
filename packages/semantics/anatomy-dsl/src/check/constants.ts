/** What the command prints when it is called without a command or a file. */
export const USAGE = "Usage: anatomy-dsl check <path...>  (- reads stdin)";

/** The file argument that stands for standard input. */
export const STDIN_ARGUMENT = "-";

/** How standard input is named in the command's output. */
export const STDIN_LABEL = "<stdin>";

/** The endings a file found in a folder must have to be read as an anatomy. */
export const ANATOMY_FILE_ENDINGS = [".anatomy.yaml", ".anatomy.yml"] as const;

/** The endings a file named on its own must have: anatomy is YAML. */
export const YAML_FILE_ENDINGS = [".yaml", ".yml"] as const;

/** Folders a search for anatomy files never enters, beside hidden ones. */
export const SKIPPED_FOLDERS = ["node_modules"] as const;

/** The ids of the rules a finding can name, beside each `value.<rule>`. */
export const RULE_IDS = {
  /** The path cannot be read. */
  unreadable: "file.unreadable",
  /** A file named on its own is not a YAML file. */
  notYaml: "file.not-yaml",
  /** A folder holds no anatomy file. */
  noAnatomy: "file.no-anatomy",
  /** The text is not well-formed YAML. */
  syntax: "yaml.syntax",
  /** The YAML is not shaped as an anatomy document. */
  document: "anatomy.document",
} as const;
