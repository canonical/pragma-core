/**
 * The second check: each package is well formed. Every Turtle file parses,
 * every term it uses from a standard vocabulary is one that vocabulary
 * defines, and its data uses only classes and properties a package defines.
 *
 * Each file is parsed on its own, so a parse error names its package, its
 * file and the line the parser reports. The standard vocabularies (RDF,
 * RDFS, OWL, XSD, SHACL, SKOS, Dublin Core terms, and the engine's
 * `graphql:` terms) are checked against their own term lists
 * (`standardVocabularies.json`, and the engine's `GRAPHQL_TERMS`), so `rdfs:lable` or `xsd:strng` is reported
 * wherever it appears. A class or property used in a package's data folder
 * must be defined in some package's definitions folder (typed as a class or
 * property, or given a superclass, a superproperty, a domain or a range):
 * data cannot define its own terms. The folders are the ones the build
 * reads: a package's manifest's for an added package. A term finding names the first line of
 * the file that writes it.
 */

import { GRAPHQL_TERMS } from "@canonical/ke-graphql";
import { parse, type Quad, type Term } from "oxigraph";
import { compactUri } from "../../kernel/render/index.js";
import { harvestPrefixes } from "../../kernel/runtime/refs/index.js";
import type { FoundPackage } from "./checkConfiguration.js";
import vocabularies from "./standardVocabularies.json" with { type: "json" };
import type { CheckFinding, CheckStep } from "./types.js";

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const OWL = "http://www.w3.org/2002/07/owl#";

/** The engine's rule namespace, whose terms come from the engine itself. */
const GRAPHQL = "https://pragma.canonical.com/graphql#";

/**
 * Each standard namespace's terms: the vocabularies' lists, and the
 * `graphql:` terms the engine binds, read from the engine so they follow it.
 */
const STANDARD: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  ...Object.entries(vocabularies)
    .filter(([namespace]) => namespace !== "$comment")
    .map(
      ([namespace, terms]) =>
        [namespace, new Set(terms as string[])] as [string, Set<string>],
    ),
  [
    GRAPHQL,
    new Set(
      Object.values(GRAPHQL_TERMS).map((iri) => iri.slice(GRAPHQL.length)),
    ),
  ],
]);

/** The types that make their subject a class or a property. */
const DEFINING_TYPES = new Set([
  `${RDFS}Class`,
  `${RDFS}Datatype`,
  `${RDF}Property`,
  `${OWL}Class`,
  `${OWL}ObjectProperty`,
  `${OWL}DatatypeProperty`,
  `${OWL}AnnotationProperty`,
  `${OWL}OntologyProperty`,
  `${OWL}FunctionalProperty`,
  `${OWL}InverseFunctionalProperty`,
  `${OWL}TransitiveProperty`,
  `${OWL}SymmetricProperty`,
  `${OWL}AsymmetricProperty`,
  `${OWL}ReflexiveProperty`,
  `${OWL}IrreflexiveProperty`,
]);

/** The predicates that make their subject a class or a property. */
const DEFINING_PREDICATES = new Set([
  `${RDFS}subClassOf`,
  `${RDFS}subPropertyOf`,
  `${RDFS}domain`,
  `${RDFS}range`,
  `${OWL}equivalentClass`,
  `${OWL}equivalentProperty`,
  `${OWL}inverseOf`,
]);

/** One parsed file. */
interface ParsedFile {
  readonly packageName: string;
  /** Relative to the package's root. */
  readonly file: string;
  readonly content: string;
  readonly quads: readonly Quad[];
  /** Whether the file is under the package's definitions folder. */
  readonly isDefinitions: boolean;
  /** Whether the file is under the package's data folder. */
  readonly isData: boolean;
}

/** The first line number a parser message names. */
export function lineOf(message: string): number | undefined {
  const match = /\bline (\d+)/.exec(message);
  return match ? Number(match[1]) : undefined;
}

/** The standard namespace an IRI is in, if any. */
function standardNamespaceOf(iri: string): string | undefined {
  for (const namespace of STANDARD.keys()) {
    if (iri.startsWith(namespace)) return namespace;
  }
  return undefined;
}

/** Whether an IRI is a term its standard vocabulary defines. */
function isStandardTerm(iri: string, namespace: string): boolean {
  const local = iri.slice(namespace.length);
  return (
    STANDARD.get(namespace)?.has(local) === true ||
    (namespace === RDF && /^_[1-9][0-9]*$/.test(local))
  );
}

/** Escape a string for use inside a regular expression. */
const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The first line of `content` that writes `iri`, as `<iri>` or as a prefixed
 * name under one of the file's own prefixes. With `use`, a line where it
 * opens a statement (the subject, so the term is being described rather than
 * used) is passed over while a line using it exists.
 */
export function lineWriting(
  content: string,
  iri: string,
  prefixes: Readonly<Record<string, string>>,
  use = false,
): number | undefined {
  const forms = [escapeRegExp(`<${iri}>`)];
  for (const [prefix, namespace] of Object.entries(prefixes)) {
    if (iri.startsWith(namespace) && iri.length > namespace.length) {
      forms.push(
        `(?<![\\w:-])${escapeRegExp(`${prefix}:${iri.slice(namespace.length)}`)}(?![\\w:-])`,
      );
    }
  }
  const pattern = new RegExp(forms.join("|"));
  let fallback: number | undefined;
  // Whether the next line starts a new statement: the previous statement
  // ended with "." (or nothing came before).
  let statementEnded = true;
  const lines = content.split("\n");
  for (const [index, line] of lines.entries()) {
    const match = pattern.exec(line);
    if (match !== null) {
      const opens =
        statementEnded && match.index === line.length - line.trimStart().length;
      if (!use || !opens) return index + 1;
      fallback ??= index + 1;
    }
    const code = line
      .replace(/<[^>]*>/g, "<>")
      .replace(/"(?:[^"\\]|\\.)*"/g, '""')
      .replace(/#.*$/, "")
      .trim();
    if (code !== "") statementEnded = code.endsWith(".");
  }
  return fallback;
}

/** The terms the definitions define. */
function definedTerms(files: readonly ParsedFile[]): Set<string> {
  const defined = new Set<string>();
  for (const { isDefinitions, quads } of files) {
    if (!isDefinitions) continue;
    for (const quad of quads) {
      if (quad.subject.termType !== "NamedNode") continue;
      if (
        (quad.predicate.value === `${RDF}type` &&
          DEFINING_TYPES.has(quad.object.value)) ||
        DEFINING_PREDICATES.has(quad.predicate.value)
      ) {
        defined.add(quad.subject.value);
      }
    }
  }
  return defined;
}

/** Every IRI a quad writes, the datatypes of its literals included. */
function irisOf(quad: Quad): string[] {
  const iris: string[] = [];
  for (const term of [quad.subject, quad.predicate, quad.object] as Term[]) {
    if (term.termType === "NamedNode") iris.push(term.value);
    else if (term.termType === "Literal") iris.push(term.datatype.value);
  }
  return iris;
}

/**
 * Parse every file of every package and check its terms.
 *
 * @param packages - The packages the first check found.
 * @param prefixes - The prefixes to name terms with.
 * @returns The check's outcome, whether every file parsed (the next checks
 *   build a store, which needs every file), and the classes the data gives
 *   things, named or not.
 */
export function checkPackages(
  packages: readonly FoundPackage[],
  prefixes: Readonly<Record<string, string>>,
): {
  readonly step: CheckStep;
  readonly parsed: boolean;
  readonly typed: ReadonlySet<string>;
} {
  const findings: CheckFinding[] = [];
  const files: ParsedFile[] = [];
  for (const found of packages) {
    for (const source of found.sources) {
      const file = source.path.slice(found.name.length + 1);
      try {
        files.push({
          packageName: found.name,
          file,
          content: source.content,
          quads: parse(source.content, { format: "text/turtle" }),
          isDefinitions: file.startsWith(`${found.folders.definitions}/`),
          isData: file.startsWith(`${found.folders.data}/`),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const line = lineOf(message);
        findings.push({
          severity: "failure",
          package: found.name,
          file,
          ...(line === undefined ? {} : { line }),
          message,
        });
      }
    }
  }

  const defined = definedTerms(files);
  for (const { packageName, file, content, quads, isData } of files) {
    const filePrefixes = harvestPrefixes([{ content }]);
    const reported = new Map<
      string,
      { message: string; count: number; use: boolean }
    >();
    const report = (iri: string, message: string, use = false): void => {
      const seen = reported.get(iri);
      reported.set(iri, { message, count: (seen?.count ?? 0) + 1, use });
    };
    for (const quad of quads) {
      for (const iri of irisOf(quad)) {
        const namespace = standardNamespaceOf(iri);
        if (namespace !== undefined && !isStandardTerm(iri, namespace)) {
          report(iri, "is not a term of its vocabulary");
        }
      }
      if (!isData) continue;
      const predicate = quad.predicate.value;
      if (
        standardNamespaceOf(predicate) === undefined &&
        !defined.has(predicate)
      ) {
        report(
          predicate,
          "is a property no package's definitions define",
          true,
        );
      }
      if (
        predicate === `${RDF}type` &&
        quad.object.termType === "NamedNode" &&
        standardNamespaceOf(quad.object.value) === undefined &&
        !defined.has(quad.object.value)
      ) {
        report(
          quad.object.value,
          "is a class no package's definitions define",
          true,
        );
      }
    }
    for (const [iri, { message, count, use }] of reported) {
      const line = lineWriting(content, iri, filePrefixes, use);
      findings.push({
        severity: "failure",
        package: packageName,
        file,
        ...(line === undefined ? {} : { line }),
        message: `${compactUri(iri, prefixes)} ${message} (used ${count} time${count === 1 ? "" : "s"})`,
      });
    }
  }

  const typed = new Set<string>();
  for (const file of files) {
    if (!file.isData) continue;
    for (const quad of file.quads) {
      if (quad.predicate.value === `${RDF}type`) typed.add(quad.object.value);
    }
  }
  if (files.length > 0 && typed.size === 0 && findings.length === 0) {
    findings.push({
      severity: "failure",
      message:
        "The packages hold no records: no file in a data folder says what a thing is.",
    });
  }

  const fileCount = packages.reduce(
    (total, found) => total + found.sources.length,
    0,
  );
  return {
    step: {
      id: "packages",
      status: findings.length > 0 ? "fail" : "pass",
      summary: `${fileCount} file(s) in ${packages.length} package(s) read`,
      findings,
    },
    parsed: files.length === fileCount,
    typed,
  };
}
