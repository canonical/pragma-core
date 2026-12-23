import tokenizeSparql from "./tokenizeSparql.js";
import type {
  PrepareContext,
  PreparedSelect,
  SparqlRules,
  SparqlToken,
  SparqlVariableBinding,
} from "./types.js";

const AGGREGATES = new Set([
  "COUNT",
  "SUM",
  "MIN",
  "MAX",
  "AVG",
  "SAMPLE",
  "GROUP_CONCAT",
]);

/** One SELECT of a query, the outer one or a subquery, by token position. */
interface SelectClause {
  /** Position of the SELECT keyword. */
  start: number;
  /** Position just past the clause: its closing brace, or the end. */
  end: number;
  projectionStart: number;
  projectionEnd: number;
  whereOpen: number;
  whereClose: number;
  star: boolean;
  projected: Set<string>;
  aggregates: boolean;
  /** Position of BY in a GROUP BY clause. */
  groupBy?: number;
  subqueries: SelectClause[];
}

/** The text of a token in upper case, for keyword comparisons. */
function readKeyword(token: SparqlToken | undefined): string {
  return token?.kind === "word" ? token.text.toUpperCase() : "";
}

/** The name of a variable token without its `?` or `$`. */
function readVariable(token: SparqlToken | undefined): string | undefined {
  return token?.kind === "variable" ? token.text.slice(1) : undefined;
}

/** Whether a token is the punctuation `text`. */
function isPunct(token: SparqlToken | undefined, text: string): boolean {
  return token?.kind === "punct" && token.text === text;
}

/** Resolves an IRI against a base, when there is one and the IRI is relative. */
function resolveIri(iri: string, base: string | undefined): string {
  if (!base || /^[A-Za-z][\w+.-]*:/.test(iri)) return iri;
  return new URL(iri, base).href;
}

/**
 * Prepare the `sh:select` query of a SPARQL constraint to run as a subquery
 * after its focus node is bound, and refuse what the profile forbids.
 *
 * The query is read as tokens, so strings, IRIs and comments are never
 * rewritten. Its prologue is dropped: prefixed names are written out as
 * full IRIs with the constraint's own prefixes, and relative IRIs are
 * resolved against its own BASE, so constraints inlined into one query
 * never share declarations. `$this` becomes the focus variable, which every
 * SELECT that uses it projects: the store passes the bound focus into a
 * subquery only through its projection. Under SHACL 1.0 a subquery must
 * project `$this` itself; under 1.2 it is added, and to `GROUP BY` too.
 * A SELECT that aggregates without `GROUP BY` and does not project `$this`
 * is refused, since grouping it by the focus would drop its empty group.
 *
 * @throws When the query is not a SELECT, uses a forbidden keyword, binds a
 * pre-bound variable, uses an undeclared prefix or a variable the profile
 * cannot bind, or has a subquery the profile refuses.
 */
export default function prepareSparqlSelect(
  query: string,
  rules: SparqlRules,
  context: PrepareContext,
): PreparedSelect {
  const fail = (reason: string): never => {
    throw new Error(`SHACL: the SPARQL constraint ${context.label} ${reason}`);
  };
  const tokens = tokenizeSparql(query);
  const positions = tokens.flatMap((token, index) =>
    token.kind === "space" || token.kind === "comment" ? [] : [index],
  );
  const at = (position: number) => tokens.at(positions.at(position) ?? -1);
  const replaced = new Map<number, string>();
  const appended = new Map<number, string>();
  const removeAt = (position: number) =>
    replaced.set(positions.at(position) as number, "");

  // The prologue: PREFIX and BASE declarations, removed once read.
  const prefixes = new Map(context.prefixes);
  let base: string | undefined;
  let position = 0;
  for (;;) {
    const keyword = readKeyword(at(position));
    const name = at(position + 1);
    const iri = at(position + (keyword === "PREFIX" ? 2 : 1));
    if (keyword === "BASE" && iri?.kind === "iri") {
      base = resolveIri(iri.text.slice(1, -1), base);
      for (const offset of [0, 1]) removeAt(position + offset);
      position += 2;
    } else if (
      keyword === "PREFIX" &&
      name?.kind === "pname" &&
      name.text.endsWith(":") &&
      iri?.kind === "iri"
    ) {
      prefixes.set(
        name.text.slice(0, -1),
        resolveIri(iri.text.slice(1, -1), base),
      );
      for (const offset of [0, 1, 2]) removeAt(position + offset);
      position += 3;
    } else break;
  }
  if (readKeyword(at(position)) !== "SELECT") fail("is not a SELECT query");

  /** The position of the brace that closes the one at `open`. */
  const findClose = (open: number): number => {
    let depth = 0;
    for (let index = open; index < positions.length; index += 1) {
      if (isPunct(at(index), "{")) depth += 1;
      if (isPunct(at(index), "}")) depth -= 1;
      if (depth === 0) return index;
    }
    return fail("has unbalanced braces");
  };

  /** Reads the SELECT at `start`, which ends before `end`. */
  const readClause = (start: number, end: number): SelectClause => {
    let projectionStart = start + 1;
    if (["DISTINCT", "REDUCED"].includes(readKeyword(at(projectionStart)))) {
      projectionStart += 1;
    }
    const projected = new Set<string>();
    let aggregates = false;
    let depth = 0;
    let projectionEnd = projectionStart;
    for (; projectionEnd < end; projectionEnd += 1) {
      const token = at(projectionEnd);
      const keyword = readKeyword(token);
      if (
        depth === 0 &&
        (isPunct(token, "{") || ["WHERE", "FROM"].includes(keyword))
      ) {
        break;
      }
      if (isPunct(token, "(")) depth += 1;
      if (isPunct(token, ")")) depth -= 1;
      const name = readVariable(token);
      if (
        name !== undefined &&
        (depth === 0 || readKeyword(at(projectionEnd - 1)) === "AS")
      ) {
        projected.add(name);
      }
      if (AGGREGATES.has(keyword) && isPunct(at(projectionEnd + 1), "(")) {
        aggregates = true;
      }
    }
    let whereOpen = projectionEnd;
    while (whereOpen < end && !isPunct(at(whereOpen), "{")) whereOpen += 1;
    if (whereOpen >= end) fail("has a SELECT without a WHERE group");
    const whereClose = findClose(whereOpen);
    const subqueries: SelectClause[] = [];
    for (let index = whereOpen + 1; index < whereClose; index += 1) {
      if (isPunct(at(index), "{") && readKeyword(at(index + 1)) === "SELECT") {
        const close = findClose(index);
        subqueries.push(readClause(index + 1, close));
        index = close;
      }
    }
    let groupBy: number | undefined;
    for (let index = whereClose + 1; index < end; index += 1) {
      const keyword = readKeyword(at(index));
      if (keyword === "GROUP" && readKeyword(at(index + 1)) === "BY") {
        groupBy = index + 1;
      }
      if (keyword === "HAVING") aggregates = true;
    }
    return {
      start,
      end,
      projectionStart,
      projectionEnd,
      whereOpen,
      whereClose,
      star: isPunct(at(projectionStart), "*"),
      projected,
      aggregates,
      groupBy,
      subqueries,
    };
  };

  const outer = readClause(position, positions.length);

  // Keywords, bindings of pre-bound variables, variables and names.
  let reportsFailure = outer.projected.has("failure");
  const focusAt = new Set<number>();
  const pathAt = new Set<number>();
  for (let index = position; index < positions.length; index += 1) {
    const token = at(index) as SparqlToken;
    const keyword = readKeyword(token);
    const tokenIndex = positions.at(index) as number;
    if (rules.forbidden.includes(keyword)) fail(`uses ${keyword}`);
    if (keyword === "AS" || keyword === "VALUES") {
      const bound: string[] = [];
      for (
        let next = index + 1;
        next < positions.length &&
        (next === index + 1 || keyword === "VALUES") &&
        !isPunct(at(next), "{");
        next += 1
      ) {
        const name = readVariable(at(next));
        if (name !== undefined) bound.push(name);
      }
      const preBound = bound.find((name) => rules.preBound.includes(name));
      if (preBound) fail(`binds the pre-bound variable $${preBound}`);
    }
    const name = readVariable(token);
    if (name === "this") focusAt.add(tokenIndex);
    else if (name === "PATH") pathAt.add(tokenIndex);
    else if (name === "failure" && outer.star) reportsFailure = true;
    else if (name !== undefined && name in context.variables) {
      const binding = context.variables[name] as SparqlVariableBinding;
      if ("refused" in binding) fail(binding.refused);
      else replaced.set(tokenIndex, binding.term);
    }
    if (token.kind === "pname") {
      const colon = token.text.indexOf(":");
      const namespace = prefixes.get(token.text.slice(0, colon));
      if (namespace === undefined) {
        fail(`uses the undeclared prefix ${token.text.slice(0, colon + 1)}`);
      }
      const local = token.text.slice(colon + 1).replace(/\\(.)/g, "$1");
      replaced.set(tokenIndex, `<${namespace}${local}>`);
    }
    if (token.kind === "iri" && base) {
      replaced.set(
        tokenIndex,
        `<${resolveIri(token.text.slice(1, -1), base)}>`,
      );
    }
  }

  /** Whether `$this` appears in a clause, and whether outside any parentheses. */
  const findFocus = (clause: SelectClause) => {
    let depth = 0;
    let mentioned = false;
    let inScope = false;
    for (let index = clause.start; index < clause.end; index += 1) {
      const token = at(index);
      if (isPunct(token, "(")) depth += 1;
      if (isPunct(token, ")")) depth -= 1;
      if (readVariable(token) === "this") {
        mentioned = true;
        if (index > clause.whereOpen && depth === 0) inScope = true;
      }
    }
    return { mentioned, inScope };
  };

  /** Adds the focus to the projection of a clause, and to its GROUP BY. */
  const projectFocus = (clause: SelectClause) => {
    if (clause.aggregates && clause.groupBy === undefined) {
      fail(
        "aggregates without GROUP BY in a SELECT that does not project $this",
      );
    }
    if (clause.star) {
      const names = new Set<string>(["this"]);
      for (let index = clause.whereOpen; index < clause.end; index += 1) {
        const name = readVariable(at(index));
        const tokenIndex = positions.at(index) as number;
        if (
          name !== undefined &&
          !replaced.has(tokenIndex) &&
          !pathAt.has(tokenIndex)
        ) {
          names.add(name);
        }
      }
      const listed = [...names].map((name) =>
        name === "this" ? "\uE000" : `?${name}`,
      );
      replaced.set(
        positions.at(clause.projectionStart) as number,
        listed.join(" "),
      );
    } else {
      const last = positions.at(clause.projectionEnd - 1) as number;
      appended.set(last, " \uE000");
    }
    if (clause.groupBy !== undefined) {
      const by = positions.at(clause.groupBy) as number;
      appended.set(by, " \uE000");
    }
  };

  const visit = (clause: SelectClause, nested: boolean) => {
    const { mentioned, inScope } = findFocus(clause);
    const projects = clause.projected.has("this") || (clause.star && inScope);
    if (nested && !projects && rules.subqueriesProjectThis) {
      fail("has a subquery that does not project $this");
    }
    if (!projects && (mentioned || !nested)) projectFocus(clause);
    for (const subquery of clause.subqueries) visit(subquery, true);
  };
  visit(outer, false);

  const parts = tokens.map(
    (token, index) =>
      (focusAt.has(index)
        ? "\uE000"
        : pathAt.has(index)
          ? "\uE001"
          : (replaced.get(index) ?? token.text)) + (appended.get(index) ?? ""),
  );
  const template = parts.join("");
  return {
    reportsFailure,
    render: (focus, path) =>
      template
        .replace(/\uE000/g, () => focus)
        .replace(/\uE001/g, () => path ?? "$PATH"),
  };
}
