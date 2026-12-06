/**
 * The third check: what the packages serve satisfies the contract a Prism
 * site reads.
 *
 * The packages are built into a pack the way `sources update` builds one,
 * into the same content-addressed cache (the project is not pointed at it),
 * and the pack is booted the way `serve` boots one. So the schema checked is
 * the schema `serve` would serve, compiled by the same code. Two questions
 * are asked of it:
 *
 * 1. Does its SDL satisfy the contract (`satisfiesContract`)? Every type,
 *    field and argument the contract names must be there, at least as
 *    permissive, served from the same root type.
 * 2. Does every contract field answer? For one thing of each class that has
 *    any, one operation selects every field of every contract type, slots
 *    included, with that thing, its class, a property and a field name as
 *    the arguments (`checkContractFields`); any error, or a root lookup that
 *    finds nothing, is a failure.
 */

import { type CompilerContext, executeLocal } from "@canonical/ke-graphql";
import { satisfiesContract } from "@canonical/prism-contract";
import {
  type ConformanceExecute,
  checkContractFields,
} from "@canonical/prism-contract/testing";
import { type GraphQLSchema, printSchema } from "graphql";
import { BIN_NAME, VERSION } from "../../constants.js";
import { compactUri } from "../../kernel/render/index.js";
import { buildPack } from "../../kernel/runtime/graphpack/build.js";
import { readPack } from "../../kernel/runtime/graphpack/read.js";
import type { StoreSession } from "../../kernel/runtime/index.js";
import {
  buildPackPrefixes,
  classifySourceBuildError,
} from "../sources/runUpdate.js";
import type { FoundPackage } from "./checkConfiguration.js";
import type { CheckFinding, CheckStep } from "./types.js";

/** One class to sample, with the arguments the contract makes required. */
interface ClassSample {
  readonly ontologyClass: string;
  readonly prefix: string;
  readonly node: string;
  readonly ontologyProperty: string;
  readonly field: string;
}

/** The classes, their first instance, and the names the samples need. */
const SAMPLE_QUERY = `{
  ontologies {
    prefix
    properties { uri }
    classes {
      uri
      instanceCount
      properties { name property { uri } }
      instances(first: 1) { edges { node { uri } } }
    }
  }
}`;

/** The shape {@link SAMPLE_QUERY} answers with. */
interface SampleAnswer {
  readonly ontologies: readonly {
    readonly prefix: string;
    readonly properties: readonly { readonly uri: string }[];
    readonly classes: readonly {
      readonly uri: string;
      readonly instanceCount: number;
      readonly properties: readonly {
        readonly name: string;
        readonly property: { readonly uri: string };
      }[];
      readonly instances: {
        readonly edges: readonly { readonly node: { readonly uri: string } }[];
      };
    }[];
  }[];
}

/** The provenance label `sources update` records for the same packages. */
const sourceRefOf = (packages: readonly FoundPackage[]): string =>
  packages
    .map((found) =>
      found.kind === "file"
        ? found.name
        : `${found.name}@${found.kind}:${found.resolved}`,
    )
    .join(", ");

/** Run an operation against a schema, the way `serve` does. */
function executorFor(
  schema: GraphQLSchema,
  context: () => CompilerContext,
): ConformanceExecute {
  return async (source, variables) =>
    (await executeLocal({
      schema,
      source,
      variableValues: variables === undefined ? undefined : { ...variables },
      contextValue: context(),
    })) as Awaited<ReturnType<ConformanceExecute>>;
}

/** One sample per class that has an instance. */
function samplesOf(answer: SampleAnswer): ClassSample[] {
  const anyProperty = answer.ontologies.flatMap((o) => o.properties)[0]?.uri;
  const samples: ClassSample[] = [];
  for (const ontology of answer.ontologies) {
    for (const cls of ontology.classes) {
      const node = cls.instances.edges[0]?.node.uri;
      if (cls.instanceCount === 0 || node === undefined) continue;
      const field = cls.properties[0];
      const ontologyProperty =
        field?.property.uri ?? ontology.properties[0]?.uri ?? anyProperty;
      if (ontologyProperty === undefined) continue;
      samples.push({
        ontologyClass: cls.uri,
        prefix: ontology.prefix,
        node,
        ontologyProperty,
        field: field?.name ?? "",
      });
    }
  }
  return samples;
}

/**
 * Ask the two questions of a served schema.
 *
 * @param schema - The schema a provider serves.
 * @param execute - How an operation reaches it.
 * @param prefixes - The prefixes to name things with.
 * @returns The check's outcome.
 * @note Impure — runs one operation per sampled class through `execute`.
 */
export async function checkServedSchema(
  schema: GraphQLSchema,
  execute: ConformanceExecute,
  prefixes: Readonly<Record<string, string>>,
): Promise<CheckStep> {
  const violations = satisfiesContract(printSchema(schema)).violations;
  if (violations.length > 0) {
    return {
      id: "contract",
      status: "fail",
      summary: "the schema does not satisfy the contract",
      findings: violations.map((violation) => ({
        severity: "failure",
        message: `${violation.code}: ${violation.message}`,
      })),
    };
  }

  const sampled = await execute(SAMPLE_QUERY);
  const findings: CheckFinding[] = (sampled.errors ?? []).map((error) => ({
    severity: "failure",
    message: error.message,
  }));
  const samples = sampled.data
    ? samplesOf(sampled.data as unknown as SampleAnswer)
    : [];
  for (const sample of samples) {
    for (const message of await checkContractFields(execute, sample)) {
      findings.push({
        severity: "failure",
        thing: compactUri(sample.node, prefixes),
        message: `${compactUri(sample.ontologyClass, prefixes)}: ${message}`,
      });
    }
  }
  return {
    id: "contract",
    status: findings.length > 0 ? "fail" : "pass",
    summary: `the schema satisfies the contract; every contract field was asked of one thing in each of ${samples.length} class(es)`,
    findings,
  };
}

/**
 * Build the packages and ask the two questions.
 *
 * @param packages - The packages the first check found (every file parses).
 * @param configPrefixes - The configuration's prefixes.
 * @returns The check's outcome, and the booted session for the next check
 *   (absent when the packages could not be built). The caller disposes it.
 * @note Impure — builds a pack into the cache, boots it, runs queries.
 */
export async function checkContract(
  packages: readonly FoundPackage[],
  configPrefixes: Readonly<Record<string, string>> | undefined,
): Promise<{ readonly step: CheckStep; readonly session?: StoreSession }> {
  const inputs = packages.flatMap((found) => found.sources);
  const prefixes = buildPackPrefixes(inputs, configPrefixes);
  let session: StoreSession;
  try {
    const built = await buildPack(inputs, {
      name: BIN_NAME,
      version: VERSION,
      sourceRef: sourceRefOf(packages),
      prefixes,
      stories: packages.flatMap((found) => found.stories),
    });
    session = await readPack(built.dir);
  } catch (error) {
    const classified = await classifySourceBuildError(error, inputs);
    return {
      step: {
        id: "contract",
        status: "fail",
        summary: "the packages cannot be built into a store",
        findings: [{ severity: "failure", message: classified.message }],
      },
    };
  }

  return {
    step: await checkServedSchema(
      session.schema,
      executorFor(session.schema, () => session.createContext(session.store)),
      session.prefixes,
    ),
    session,
  };
}
