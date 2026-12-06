/**
 * Why text that holds a second YAML document is rejected. The `yaml`
 * package's own message for it advises its multi-document API, which is no
 * repair for an anatomy: an anatomy is one document.
 */
export const MULTIPLE_DOCUMENTS_REASON =
  "an anatomy is one YAML document, and a second `---` starts another";

/** Why text with a key repeated in one mapping is rejected. */
export const DUPLICATE_KEY_REASON = "Map keys must be unique";

/**
 * The deepest flow nesting (`[` and `{`) anatomy text may hold. An anatomy
 * nests a few levels; deeper text is refused before it is parsed.
 */
export const MAX_FLOW_DEPTH = 64;

/**
 * The furthest column a line's content may start at, counting the dashes of
 * compact sequences (`- - x`). It bounds block nesting the same way.
 */
export const MAX_INDENT = 256;

/** Why text nested past those bounds is rejected. */
export const TOO_DEEP_REASON = `nested deeper than an anatomy is: more than ${MAX_FLOW_DEPTH} levels of brackets, or content past column ${MAX_INDENT}`;
