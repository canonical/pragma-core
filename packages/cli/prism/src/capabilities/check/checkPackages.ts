/**
 * The second check: each package is well formed. Every Turtle file parses,
 * and the data uses only terms that are defined.
 *
 * Each file is parsed on its own, so a parse error names its package, its
 * file and the line the parser reports. A term is defined when some file of
 * some configured package states it as a class or a property (typed as one,
 * or given a superclass, a superproperty, a domain or a range), or when it
 * belongs to a standard vocabulary the engine reads without definitions.
 * Only the files under a package's `data/` are held to that; definitions may
 * use terms from anywhere.
 */

import { parse, type Quad } from "oxigraph";
import { compactUri } from "../../kernel/render/index.js";
import type { FoundPackage } from "./checkConfiguration.js";
import type { CheckFinding, CheckStep } from "./types.js";

const RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const RDFS = "http://www.w3.org/2000/01/rdf-schema#";
const OWL = "http://www.w3.org/2002/07/owl#";

/**
 * The vocabularies a package may use without defining them: the W3C ones the
 * engine reads (RDF, RDFS, OWL, XSD, SHACL, SKOS, Dublin Core terms) and the
 * engine's own rule terms.
 */
const STANDARD_NAMESPACES: readonly string[] = [
  RDF,
  RDFS,
  OWL,
  "http://www.w3.org/2001/XMLSchema#",
  "http://www.w3.org/ns/shacl#",
  "http://www.w3.org/2004/02/skos/core#",
  "http://purl.org/dc/terms/",
  "https://pragma.canonical.com/graphql#",
];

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
  readonly quads: readonly Quad[];
}

/** The first line number a parser message names. */
export function lineOf(message: string): number | undefined {
  const match = /\bline (\d+)/.exec(message);
  return match ? Number(match[1]) : undefined;
}

/** The terms the parsed files define. */
function definedTerms(files: readonly ParsedFile[]): Set<string> {
  const defined = new Set<string>();
  for (const { quads } of files) {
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

/**
 * Parse every file of every package and check the data's terms.
 *
 * @param packages - The packages the first check found.
 * @param prefixes - The prefixes to name terms with.
 * @returns The check's outcome, and whether every file parsed (the next checks
 *   build a store, which needs every file).
 */
export function checkPackages(
  packages: readonly FoundPackage[],
  prefixes: Readonly<Record<string, string>>,
): { readonly step: CheckStep; readonly parsed: boolean } {
  const findings: CheckFinding[] = [];
  const files: ParsedFile[] = [];
  for (const found of packages) {
    for (const source of found.sources) {
      const file = source.path.slice(found.name.length + 1);
      try {
        files.push({
          packageName: found.name,
          file,
          quads: parse(source.content, { format: "text/turtle" }),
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
  const known = (iri: string): boolean =>
    defined.has(iri) ||
    STANDARD_NAMESPACES.some((namespace) => iri.startsWith(namespace));
  for (const { packageName, file, quads } of files) {
    if (!file.startsWith("data/")) continue;
    const unknown = new Map<string, { kind: string; count: number }>();
    const note = (iri: string, kind: string): void => {
      const seen = unknown.get(iri);
      unknown.set(iri, { kind, count: (seen?.count ?? 0) + 1 });
    };
    for (const quad of quads) {
      if (!known(quad.predicate.value)) note(quad.predicate.value, "property");
      if (
        quad.predicate.value === `${RDF}type` &&
        quad.object.termType === "NamedNode" &&
        !known(quad.object.value)
      ) {
        note(quad.object.value, "class");
      }
    }
    for (const [iri, { kind, count }] of unknown) {
      findings.push({
        severity: "failure",
        package: packageName,
        file,
        message: `uses the ${kind} ${compactUri(iri, prefixes)}, which no package defines (${count} time${count === 1 ? "" : "s"})`,
      });
    }
  }

  const fileCount = packages.reduce(
    (total, found) => total + found.sources.length,
    0,
  );
  const failed = findings.length > 0;
  return {
    step: {
      id: "packages",
      status: failed ? "fail" : "pass",
      summary: `${fileCount} file(s) in ${packages.length} package(s) read`,
      findings,
    },
    parsed: files.length === fileCount,
  };
}
