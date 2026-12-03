import compileValueFilter from "./compileValueFilter.js";
import { SH } from "./constants.js";
import formatTerm from "./formatTerm.js";
import readCount from "./readCount.js";
import readParameter from "./readParameter.js";
import type { ConstraintDraft, ReadScope } from "./types.js";

// The string-based components: lengths, patterns, line breaks and language
// tags of value nodes.

/** `sh:minLength`: the string form of each value node is at least this long. */
export function readMinLength(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "minLength",
    "MinLengthConstraintComponent",
    (value) => {
      const length = readCount(value);
      return (compile) =>
        compileValueFilter(
          compile,
          (v) =>
            `isBlank(${v}) || !COALESCE(STRLEN(STR(${v})) >= ${length}, false)`,
        );
    },
  );
}

/** `sh:maxLength`: the string form of each value node is at most this long. */
export function readMaxLength(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "maxLength",
    "MaxLengthConstraintComponent",
    (value) => {
      const length = readCount(value);
      return (compile) =>
        compileValueFilter(
          compile,
          (v) =>
            `isBlank(${v}) || !COALESCE(STRLEN(STR(${v})) <= ${length}, false)`,
        );
    },
  );
}

/** `sh:pattern` with optional `sh:flags`: the string form of each value node matches. */
export function readPattern(scope: ReadScope): ConstraintDraft[] {
  const [flags] = scope.graph.findObjects(scope.shape, `${SH}flags`);
  return readParameter(
    scope,
    "pattern",
    "PatternConstraintComponent",
    (value) => {
      const regex = formatTerm({ termType: "Literal", value: value.value });
      const flagArgument = flags
        ? `, ${formatTerm({ termType: "Literal", value: flags.value })}`
        : "";
      return (compile) =>
        compileValueFilter(
          compile,
          (v) =>
            `isBlank(${v}) || !COALESCE(REGEX(STR(${v}), ${regex}${flagArgument}), false)`,
        );
    },
  ).map((draft) =>
    flags
      ? {
          ...draft,
          triples: [
            ...draft.triples,
            { predicate: `${SH}flags`, object: flags },
          ],
        }
      : draft,
  );
}

/** `sh:singleLine true`: no literal value node contains a line break. */
export function readSingleLine(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "singleLine",
    "SingleLineConstraintComponent",
    (value) => {
      const active = value.value === "true";
      return (compile) =>
        compileValueFilter(compile, (v) =>
          active
            ? `isLiteral(${v}) && REGEX(STR(${v}), "[\\\\n\\\\u000B\\\\f\\\\r]")`
            : "false",
        );
    },
  );
}

/** `sh:languageIn`: each value node is a literal with a matching language tag. */
export function readLanguageIn(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "languageIn",
    "LanguageInConstraintComponent",
    (value) => {
      const languages = scope.readList(value);
      if (!languages) {
        throw new Error(
          `SHACL: sh:languageIn needs a list, got ${formatTerm(value)}`,
        );
      }
      return (compile) =>
        compileValueFilter(compile, (v) => {
          const matches = languages.map(
            (language) =>
              `langMatches(LANG(${v}), ${formatTerm({ termType: "Literal", value: language.value })})`,
          );
          return `!COALESCE(isLiteral(${v}) && (${matches.join(" || ") || "false"}), false)`;
        });
    },
  );
}

/**
 * `sh:uniqueLang true`: no two value nodes share a language tag (and base
 * direction). One result per shared tag, without a value.
 */
export function readUniqueLang(scope: ReadScope): ConstraintDraft[] {
  return readParameter(
    scope,
    "uniqueLang",
    "UniqueLangConstraintComponent",
    (value) => {
      const active = value.value === "true";
      return (compile) => {
        if (!active) return { pattern: "FILTER(false)" };
        const first = compile.bindValueNodes();
        const second = compile.bindValueNodes();
        const tag = compile.createVariable();
        return {
          pattern: `${first.pattern} ${second.pattern}
          FILTER(!sameTerm(${first.variable}, ${second.variable}) && LANG(${first.variable}) != ""
            && LANG(${first.variable}) = LANG(${second.variable})
            && COALESCE(LANGDIR(${first.variable}), "") = COALESCE(LANGDIR(${second.variable}), ""))
          BIND(CONCAT(LANG(${first.variable}), "--", COALESCE(LANGDIR(${first.variable}), "")) AS ${tag})`,
          keys: [tag],
        };
      };
    },
  );
}
