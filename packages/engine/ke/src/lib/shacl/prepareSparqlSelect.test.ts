import { describe, expect, it } from "vitest";
import prepareSparqlSelect from "./prepareSparqlSelect.js";
import shacl10Profile from "./shacl10Profile.js";
import shacl12Profile from "./shacl12Profile.js";
import type { SparqlRules, SparqlVariableBinding } from "./types.js";

/** Prepares a query and renders it with `?f` as focus and `<p>` as path. */
function render(
  query: string,
  rules: SparqlRules = shacl12Profile.sparql,
  variables: Record<string, SparqlVariableBinding> = {},
): string {
  return prepareSparqlSelect(query, rules, {
    prefixes: [["ex", "http://example.org/"]],
    variables,
    label: "<c>",
  })
    .render("?f", "<p>")
    .replace(/\s+/g, " ")
    .trim();
}

describe("prepareSparqlSelect", () => {
  describe("the focus", () => {
    it("projects the focus when $this appears only inside an expression", () => {
      expect(
        render(
          `SELECT ?value (STR($this) AS ?label) WHERE { $this ex:p ?value }`,
        ),
      ).toBe(
        "SELECT ?value (STR(?f) AS ?label) ?f WHERE { ?f <http://example.org/p> ?value }",
      );
    });

    it("leaves a projection that names $this, or a * that has it in scope", () => {
      expect(render(`SELECT DISTINCT $this WHERE { $this ex:p 1 }`)).toBe(
        "SELECT DISTINCT ?f WHERE { ?f <http://example.org/p> 1 }",
      );
      expect(render(`SELECT * WHERE { $this ex:p ?v }`)).toBe(
        "SELECT * WHERE { ?f <http://example.org/p> ?v }",
      );
    });

    it("spells a * out when $this is not in scope", () => {
      expect(render(`SELECT * WHERE { FILTER($this = ?x) }`)).toBe(
        "SELECT ?f ?x WHERE { FILTER(?f = ?x) }",
      );
    });

    it("never rewrites strings, IRIs or comments", () => {
      expect(
        render(`SELECT $this WHERE { $this <http://e/$this> "$this" # $this
        }`),
      ).toBe('SELECT ?f WHERE { ?f <http://e/$this> "$this" # $this }');
    });

    it("adds the focus to GROUP BY", () => {
      expect(
        render(
          `SELECT (COUNT(?v) AS ?n) WHERE { $this ex:p ?v } GROUP BY ?v HAVING (COUNT(?v) > 1)`,
        ),
      ).toBe(
        "SELECT (COUNT(?v) AS ?n) ?f WHERE { ?f <http://example.org/p> ?v } GROUP BY ?f ?v HAVING (COUNT(?v) > 1)",
      );
    });

    it("refuses to group a SELECT that aggregates without GROUP BY", () => {
      expect(() =>
        render(`SELECT (COUNT(?v) AS ?n) WHERE { $this ex:p ?v }`),
      ).toThrow("aggregates without GROUP BY");
    });
  });

  describe("subqueries", () => {
    it("under 1.2, projects the focus in a subquery that uses $this", () => {
      expect(
        render(
          `SELECT $this WHERE { { SELECT ?v WHERE { $this ex:p ?v } } { SELECT ?w WHERE { ?w ex:p 1 } } }`,
        ),
      ).toBe(
        "SELECT ?f WHERE { { SELECT ?v ?f WHERE { ?f <http://example.org/p> ?v } } { SELECT ?w WHERE { ?w <http://example.org/p> 1 } } }",
      );
    });

    it("under 1.2, refuses a subquery that aggregates over $this without GROUP BY", () => {
      expect(() =>
        render(
          `SELECT $this WHERE { { SELECT (COUNT(?v) AS ?n) WHERE { $this ex:p ?v } } }`,
        ),
      ).toThrow("aggregates without GROUP BY");
    });

    it("under 1.0, refuses a subquery that does not project $this", () => {
      const rules = shacl10Profile.sparql;
      for (const query of [
        `SELECT $this WHERE { { SELECT ?v WHERE { $this ex:p ?v } } }`,
        `SELECT $this WHERE { { SELECT ?o WHERE { ?o ex:p ?c } } }`,
        `SELECT $this WHERE { { SELECT * WHERE { FILTER($this = ex:a) } } }`,
      ]) {
        expect(() => render(query, rules)).toThrow(
          "has a subquery that does not project $this",
        );
      }
      expect(
        render(
          `SELECT $this WHERE { { SELECT * WHERE { $this ex:p ?v } } }`,
          rules,
        ),
      ).toBe(
        "SELECT ?f WHERE { { SELECT * WHERE { ?f <http://example.org/p> ?v } } }",
      );
    });
  });

  describe("restrictions", () => {
    it("refuses forbidden keywords, matched as words only", () => {
      expect(() =>
        render(`SELECT $this WHERE { $this ?p ?o MINUS { $this ?p 1 } }`),
      ).toThrow("<c> uses MINUS");
      expect(() =>
        render(`SELECT $this WHERE { SERVICE <http://x> { ?a ?b ?c } }`),
      ).toThrow("uses SERVICE");
      expect(
        render(
          `SELECT $this ?values WHERE { $this a <http://schema.org/Service> ; ex:p ?values }`,
          shacl10Profile.sparql,
        ),
      ).toContain("<http://schema.org/Service>");
      expect(() =>
        render(`SELECT $this WHERE { VALUES ?v { 1 } }`, shacl10Profile.sparql),
      ).toThrow("uses VALUES");
    });

    it("refuses AS and VALUES on a pre-bound variable", () => {
      expect(() =>
        render(`SELECT $this WHERE { BIND(<http://e/z> AS $this) }`),
      ).toThrow("binds the pre-bound variable $this");
      expect(() =>
        render(`SELECT $this WHERE { VALUES $this { ex:a } }`),
      ).toThrow("binds the pre-bound variable $this");
      expect(() =>
        render(`SELECT $this WHERE { VALUES (?a ?this) { (1 2) } }`),
      ).toThrow("binds the pre-bound variable $this");
      expect(
        render(`SELECT $this ?v WHERE { VALUES ?v { "x" } $this ex:p ?v }`),
      ).toBe(
        'SELECT ?f ?v WHERE { VALUES ?v { "x" } ?f <http://example.org/p> ?v }',
      );
    });
  });

  describe("names", () => {
    it("writes prefixed names out with the constraint's own prefixes", () => {
      expect(
        render(
          String.raw`PREFIX p: <http://b.example/> PREFIX : <http://d.example/> SELECT $this WHERE { $this p:flag\-x :q ex:r }`,
        ),
      ).toBe(
        "SELECT ?f WHERE { ?f <http://b.example/flag-x> <http://d.example/q> <http://example.org/r> }",
      );
      expect(() => render(`SELECT $this WHERE { $this q:p 1 }`)).toThrow(
        "uses the undeclared prefix q:",
      );
    });

    it("resolves relative IRIs against the query's BASE", () => {
      expect(
        render(
          `BASE <http://example.org/a/> PREFIX r: <rel/> SELECT $this WHERE { $this <p> r:x ; <http://other/q> 1 }`,
        ),
      ).toBe(
        "SELECT ?f WHERE { ?f <http://example.org/a/p> <http://example.org/a/rel/x> ; <http://other/q> 1 }",
      );
    });

    it("binds the shape variables and $PATH, and refuses those the profile cannot bind", () => {
      expect(
        render(
          `SELECT $this WHERE { $this $PATH $currentShape }`,
          shacl12Profile.sparql,
          {
            currentShape: { term: "<http://e/s>" },
          },
        ),
      ).toBe("SELECT ?f WHERE { ?f <p> <http://e/s> }");
      expect(() =>
        render(
          `SELECT $this WHERE { GRAPH $shapesGraph {} }`,
          shacl12Profile.sparql,
          {
            shapesGraph: { refused: "uses $shapesGraph" },
          },
        ),
      ).toThrow("<c> uses $shapesGraph");
      expect(
        prepareSparqlSelect(
          "SELECT $this WHERE { $this $PATH ?v }",
          shacl12Profile.sparql,
          {
            prefixes: [],
            variables: {},
            label: "<c>",
          },
        ).render("?f"),
      ).toBe("SELECT ?f WHERE { ?f $PATH ?v }");
    });

    it("leaves bound shape variables out of a spelled-out *", () => {
      expect(
        render(
          `SELECT * WHERE { FILTER(?x = $currentShape) }`,
          shacl12Profile.sparql,
          {
            currentShape: { term: "<http://e/s>" },
          },
        ),
      ).toBe("SELECT ?f ?x WHERE { FILTER(?x = <http://e/s>) }");
    });
  });

  describe("failures", () => {
    it("tells whether the query can report ?failure", () => {
      const prepare = (query: string) =>
        prepareSparqlSelect(query, shacl12Profile.sparql, {
          prefixes: [],
          variables: {},
          label: "<c>",
        }).reportsFailure;
      expect(
        prepare("SELECT $this ?failure WHERE { BIND(true AS ?failure) }"),
      ).toBe(true);
      expect(prepare("SELECT $this (true AS ?failure) WHERE {}")).toBe(true);
      expect(
        prepare("SELECT * WHERE { $this ?p ?o BIND(true AS ?failure) }"),
      ).toBe(true);
      expect(prepare("SELECT * WHERE { $this ?p ?o }")).toBe(false);
      expect(prepare("SELECT $this WHERE { BIND(true AS ?failure) }")).toBe(
        false,
      );
    });

    it("refuses what is not a SELECT query", () => {
      expect(() => render("ASK {}")).toThrow("is not a SELECT query");
      expect(() => render("PREFIX")).toThrow("is not a SELECT query");
      expect(() =>
        render("PREFIX ex:x <http://e/> SELECT $this WHERE {}"),
      ).toThrow("is not a SELECT query");
      expect(() => render("SELECT $this WHERE { $this ?p ?o")).toThrow(
        "has unbalanced braces",
      );
      expect(() => render("SELECT $this")).toThrow(
        "has a SELECT without a WHERE group",
      );
    });
  });
});
