/**
 * Every module reference a script makes, read from a small tokenizer rather
 * than line patterns, so neither formatting nor a comment hides one: static
 * `import`/`export … from`, side-effect imports, dynamic `import()`,
 * `import.meta.resolve()`, `require()`/`.resolve()`, and
 * `new URL(…, import.meta.url)`. A reference whose target is not a plain
 * string literal is reported as such, so a computed path cannot slip by.
 */

/** One lexical token: a plain string, a template literal, or anything else. */
interface Token {
  readonly kind: "string" | "template" | "word" | "punct";
  readonly text: string;
}

/** A module reference found in a script. */
export interface ModuleReference {
  /** How the script names it. */
  readonly form: "static" | "dynamic" | "resolve" | "require" | "url";
  /** The literal target, or `undefined` when it is computed. */
  readonly target: string | undefined;
}

/** Tokens after which a `/` opens a regular expression, not a division. */
const REGEX_AFTER = new Set([
  "(",
  ",",
  "=",
  ":",
  "[",
  "!",
  "&",
  "|",
  "?",
  "{",
  "}",
  ";",
  "return",
  "",
]);

/** Split a source into tokens, dropping comments and whitespace. */
function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const last = (): string => tokens.at(-1)?.text ?? "";
  while (i < source.length) {
    const c = source[i] as string;
    const next = source[i + 1];
    if (/\s/.test(c)) {
      i++;
    } else if (c === "/" && next === "/") {
      i = source.indexOf("\n", i);
      if (i < 0) break;
    } else if (c === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 2;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      let text = "";
      while (j < source.length && source[j] !== c) {
        if (source[j] === "\\") j++;
        text += source[j];
        j++;
      }
      tokens.push({ kind: "string", text });
      i = j + 1;
    } else if (c === "`") {
      let j = i + 1;
      let depth = 0;
      while (j < source.length && !(source[j] === "`" && depth === 0)) {
        if (source[j] === "\\") j++;
        else if (source[j] === "$" && source[j + 1] === "{") {
          depth++;
          j++;
        } else if (source[j] === "}" && depth > 0) depth--;
        j++;
      }
      tokens.push({ kind: "template", text: source.slice(i + 1, j) });
      i = j + 1;
    } else if (c === "/" && REGEX_AFTER.has(last())) {
      let j = i + 1;
      let inClass = false;
      while (j < source.length && (source[j] !== "/" || inClass)) {
        if (source[j] === "\\") j++;
        else if (source[j] === "[") inClass = true;
        else if (source[j] === "]") inClass = false;
        j++;
      }
      i = j + 1;
      while (/[a-z]/i.test(source[i] ?? "")) i++;
      tokens.push({ kind: "punct", text: "/regex/" });
    } else if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1;
      while (/[\w$]/.test(source[j] ?? "")) j++;
      tokens.push({ kind: "word", text: source.slice(i, j) });
      i = j;
    } else {
      tokens.push({ kind: "punct", text: c });
      i++;
    }
  }
  return tokens;
}

/** The literal a call's first argument is, or `undefined` when computed. */
function literalArgument(tokens: Token[], open: number): string | undefined {
  const first = tokens[open + 1];
  const after = tokens[open + 2]?.text;
  return first?.kind === "string" && (after === ")" || after === ",")
    ? first.text
    : undefined;
}

/** Whether `tokens` from `at` spell `words` (punctuation included). */
function spells(tokens: Token[], at: number, words: string[]): boolean {
  return words.every((word, k) => tokens[at + k]?.text === word);
}

/** The index of the parenthesis closing the one at `open`. */
function closing(tokens: Token[], open: number): number {
  let depth = 0;
  for (let k = open; k < tokens.length; k++) {
    const text = tokens[k]?.text;
    if (text === "(") depth++;
    else if (text === ")" && --depth === 0) return k;
  }
  return tokens.length;
}

/**
 * Every module reference in a script.
 *
 * @param source - The script's text.
 * @returns Its references, in order.
 */
export function moduleReferences(source: string): ModuleReference[] {
  const tokens = tokenize(source);
  const found: ModuleReference[] = [];
  tokens.forEach((token, k) => {
    const prev = tokens[k - 1]?.text;
    const next = tokens[k + 1];
    if (token.text === "from" && token.kind === "word") {
      if (next?.kind === "string") {
        found.push({ form: "static", target: next.text });
      }
    } else if (token.text === "import" && token.kind === "word") {
      if (next?.kind === "string" && prev !== ".") {
        found.push({ form: "static", target: next.text });
      } else if (next?.text === "(") {
        found.push({ form: "dynamic", target: literalArgument(tokens, k + 1) });
      } else if (spells(tokens, k + 1, [".", "meta", ".", "resolve", "("])) {
        found.push({
          form: "resolve",
          target: literalArgument(tokens, k + 5),
        });
      }
    } else if (
      token.kind === "word" &&
      (token.text === "require" ||
        (token.text === "resolve" &&
          prev === "." &&
          [")", "require"].includes(tokens[k - 2]?.text ?? ""))) &&
      next?.text === "(" &&
      !spells(tokens, k - 4, ["import", ".", "meta", "."])
    ) {
      found.push({ form: "require", target: literalArgument(tokens, k + 1) });
    } else if (
      token.text === "new" &&
      next?.text === "URL" &&
      tokens[k + 2]?.text === "("
    ) {
      const end = closing(tokens, k + 2);
      const relativeToModule = tokens
        .slice(k + 3, end)
        .some((_, m) =>
          spells(tokens, k + 3 + m, ["import", ".", "meta", ".", "url"]),
        );
      if (relativeToModule) {
        found.push({ form: "url", target: literalArgument(tokens, k + 2) });
      }
    }
  });
  return found;
}

/**
 * Every string and template literal in a script, for a check no reference form
 * escapes: a path spelled into a string (for a spawned process, say).
 *
 * @param source - The script's text.
 * @returns The literals' contents.
 */
export function stringLiterals(source: string): string[] {
  return tokenize(source)
    .filter((token) => token.kind === "string" || token.kind === "template")
    .map((token) => token.text);
}
