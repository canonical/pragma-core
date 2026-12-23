/**
 * The third check: what the packages serve satisfies the contract a Prism
 * site reads.
 *
 * The packages are built into a pack the way `sources update` builds one and
 * booted the way a read boots one, so the schema checked is the schema
 * `serve` serves, compiled by the same code. A pack this check built and the
 * project does not point at is removed afterwards. Two questions are asked:
 *
 * 1. Does its SDL satisfy the contract (`satisfiesContract`)? Every type,
 *    field and argument the contract names must be there, at least as
 *    permissive, served from the same root type.
 * 2. Does every contract field answer? Once, from the query root, every
 *    field of every contract type (`checkContractFields`). Then, for up to
 *    {@link INSTANCES_PER_CLASS} things of each class (the first ones the
 *    class lists), every contract field reachable from that thing and from
 *    its class, slots included. Any error, or a lookup that finds nothing,
 *    is a failure. A concrete class with no things, of its own or below
 *    it, is a warning. (A graph with no records fails the packages check.)
 *
 * A compile the engine refuses because of a shape is not the contract's
 * failure: it is handed to the shapes check.
 */

import { rmSync } from "node:fs";
import { type CompilerContext, executeLocal } from "@canonical/ke-graphql";
import { readContractSdl, satisfiesContract } from "@canonical/prism-contract";
import {
  type ConformanceExecute,
  checkContractFields,
} from "@canonical/prism-contract/testing";
import {
  buildSchema,
  type GraphQLSchema,
  getNamedType,
  isInterfaceType,
  isLeafType,
  isNonNullType,
  isObjectType,
  printSchema,
} from "graphql";
import { BIN_NAME, VERSION } from "../../constants.js";
import { compactUri } from "../../kernel/render/index.js";
import { buildPack } from "../../kernel/runtime/graphpack/build.js";
import { readPack } from "../../kernel/runtime/graphpack/read.js";
import type { StoreSession } from "../../kernel/runtime/index.js";
import { readActivePack } from "../../kernel/runtime/paths.js";
import {
  buildPackPrefixes,
  classifySourceBuildError,
} from "../sources/runUpdate.js";
import type { FoundPackage } from "./checkConfiguration.js";
import type { CheckFinding, CheckStep } from "./types.js";

/** How many things of each class are asked every contract field. */
export const INSTANCES_PER_CLASS = 5;

/** One thing to sample, with the arguments the contract makes required. */
interface ClassSample {
  readonly ontologyClass: string;
  readonly prefix: string;
  readonly node: string;
  readonly ontologyProperty: string;
  readonly field: string;
  /** The thing's label, which a search for it finds. */
  readonly search: string;
}

/** The longest text the engine searches for, in UTF-16 code units. */
const MAX_SEARCH_TEXT = 256;

/**
 * The most pages one list is read in: 1,000 pages of 100, far beyond any
 * graph a site serves, so a provider whose cursors never end stops here.
 */
const MAX_PAGES = 1_000;

/** The selection of a page's flags. */
const PAGE_INFO = "pageInfo { hasNextPage endCursor }";

/** The namespaces the provider serves. */
const PREFIXES_QUERY = "{ ontologies { prefix } }";

/** A namespace's first property, for a sample with no field of its own. */
const PROPERTY_QUERY = `query ($prefix: String!) {
  ontology(prefix: $prefix) { properties(first: 1) { edges { node { uri } } } }
}`;

/**
 * One page of a namespace's classes, with their first instances and the
 * names the samples need: the first page of each class's subclasses and
 * properties, whose further pages {@link CLASS_LIST_QUERY} reads.
 */
const CLASSES_QUERY = `query ($prefix: String!, $after: String) {
  ontology(prefix: $prefix) {
    list: classes(first: 100, after: $after) {
      edges { node {
        uri
        isAbstract
        instanceCount
        subclasses(first: 100) { edges { node { uri } } ${PAGE_INFO} }
        properties(first: 100) { edges { node { name property { uri } } } ${PAGE_INFO} }
        instances(first: ${INSTANCES_PER_CLASS}) { edges { node { uri _meta { slots { label } } } } }
      } }
      ${PAGE_INFO}
    }
  }
}`;

/** One further page of a class's subclasses or properties. */
const CLASS_LIST_QUERY = (field: "subclasses" | "properties"): string =>
  `query ($uri: String!, $after: String) {
  ontologyClass(uri: $uri) {
    list: ${field}(first: 100, after: $after) { edges { node { ${
      field === "subclasses" ? "uri" : "name property { uri }"
    } } } ${PAGE_INFO} }
  }
}`;

/** One page of a connection, as the queries select it. */
interface Page<T> {
  readonly edges: readonly { readonly node: T }[];
  readonly pageInfo: {
    readonly hasNextPage: boolean;
    readonly endCursor: string | null;
  };
}

/** A class's property, as the queries select it. */
interface PropertyAnswer {
  readonly name: string;
  readonly property: { readonly uri: string };
}

/** One class as {@link CLASSES_QUERY} answers it. */
interface ClassAnswer {
  readonly uri: string;
  readonly isAbstract: boolean;
  readonly instanceCount: number;
  readonly subclasses: Page<{ readonly uri: string }>;
  readonly properties: Page<PropertyAnswer>;
  readonly instances: Page<{
    readonly uri: string;
    readonly _meta: { readonly slots: { readonly label: string } };
  }>;
}

/** One class with every subclass and property read. */
interface ClassRead {
  readonly uri: string;
  readonly isAbstract: boolean;
  readonly instanceCount: number;
  readonly subclasses: readonly string[];
  readonly properties: readonly PropertyAnswer[];
  readonly instances: ClassAnswer["instances"];
}

/** One namespace: its prefix, its first property, and every class. */
interface OntologyAnswer {
  readonly prefix: string;
  readonly property: string | undefined;
  readonly classes: readonly ClassRead[];
}

/** The nodes of a connection's edges, in order. */
const readNodes = <T>(connection: Pick<Page<T>, "edges">): T[] =>
  connection.edges.map((edge) => edge.node);

/**
 * Every item of a list a provider pages, from the page after `after` on,
 * with the errors the pages answered with and a line when the provider's
 * paging does not end: a page that starts with an item already read (a
 * cursor ignored or not held), or more than {@link MAX_PAGES} pages.
 *
 * @note Impure — runs operations through `execute`.
 */
async function readPages<T>(
  execute: ConformanceExecute,
  label: string,
  source: string,
  variables: Readonly<Record<string, unknown>>,
  keyOf: (item: T) => string,
  after: string | null = null,
): Promise<{ items: T[]; problems: string[] }> {
  const items: T[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  let cursor = after;
  for (let turn = 0; ; turn += 1) {
    if (turn === MAX_PAGES) {
      problems.push(`${label}: more than ${MAX_PAGES} pages; stopped reading`);
      break;
    }
    const answer = await execute(source, { ...variables, after: cursor });
    problems.push(...(answer.errors ?? []).map((error) => error.message));
    const root = answer.data
      ? (Object.values(answer.data).at(0) as { list: Page<T> } | null)
      : null;
    if (!root) break;
    const page = readNodes(root.list);
    const first = page.at(0);
    if (first !== undefined && seen.has(keyOf(first))) {
      problems.push(
        `${label}: a page repeats an item already read; its cursors do not resume`,
      );
      break;
    }
    for (const item of page) seen.add(keyOf(item));
    items.push(...page);
    if (!root.list.pageInfo.hasNextPage) break;
    cursor = root.list.pageInfo.endCursor;
  }
  return { items, problems };
}

/**
 * Every namespace the provider serves, with all its classes and each class's
 * subclasses and properties, walked page by page, and the problems the
 * pages answered with.
 *
 * @note Impure — runs operations through `execute`.
 */
async function readOntologies(
  execute: ConformanceExecute,
): Promise<{ ontologies: OntologyAnswer[]; errors: string[] }> {
  const listed = await execute(PREFIXES_QUERY);
  const errors = (listed.errors ?? []).map((error) => error.message);
  const prefixes = (
    (listed.data?.ontologies ?? []) as readonly { prefix: string }[]
  ).map((ontology) => ontology.prefix);
  const ontologies: OntologyAnswer[] = [];
  for (const prefix of prefixes) {
    const first = await execute(PROPERTY_QUERY, { prefix });
    errors.push(...(first.errors ?? []).map((error) => error.message));
    const property = (
      first.data?.ontology as { properties: Page<{ uri: string }> } | null
    )?.properties.edges.at(0)?.node.uri;
    const listedClasses = await readPages<ClassAnswer>(
      execute,
      `ontology(prefix: ${JSON.stringify(prefix)}) classes`,
      CLASSES_QUERY,
      { prefix },
      (cls) => cls.uri,
    );
    errors.push(...listedClasses.problems);
    const classes: ClassRead[] = [];
    for (const cls of listedClasses.items) {
      const rest = async <T>(
        field: "subclasses" | "properties",
        page: Page<T>,
        keyOf: (item: T) => string,
      ): Promise<T[]> => {
        if (!page.pageInfo.hasNextPage) return readNodes(page);
        const more = await readPages<T>(
          execute,
          `ontologyClass(uri: ${JSON.stringify(cls.uri)}) ${field}`,
          CLASS_LIST_QUERY(field),
          { uri: cls.uri },
          keyOf,
          page.pageInfo.endCursor,
        );
        errors.push(...more.problems);
        return [...readNodes(page), ...more.items];
      };
      classes.push({
        uri: cls.uri,
        isAbstract: cls.isAbstract,
        instanceCount: cls.instanceCount,
        subclasses: (
          await rest("subclasses", cls.subclasses, (sub) => sub.uri)
        ).map((sub) => sub.uri),
        properties: await rest(
          "properties",
          cls.properties,
          (row) => row.property.uri,
        ),
        instances: cls.instances,
      });
    }
    ontologies.push({ prefix, property, classes });
  }
  return { ontologies, errors };
}

/**
 * The longest start of `text` that fits in `limit` UTF-16 code units without
 * splitting a character.
 */
const cutText = (text: string, limit: number): string => {
  let cut = "";
  for (const char of text) {
    if (cut.length + char.length > limit) break;
    cut += char;
  }
  return cut;
};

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

/**
 * Up to five samples per class, and the concrete classes with no things of
 * their own or below them.
 */
function samplesOf(
  ontologies: readonly OntologyAnswer[],
  typedInData: ReadonlySet<string>,
): {
  samples: ClassSample[];
  empty: string[];
} {
  const anyProperty = ontologies.find(
    (ontology) => ontology.property !== undefined,
  )?.property;
  const classes = ontologies.flatMap((o) => o.classes);
  const byUri = new Map(classes.map((cls) => [cls.uri, cls]));
  const populated = new Map<string, boolean>();
  const hasThings = (uri: string, seen: ReadonlySet<string>): boolean => {
    const known = populated.get(uri);
    if (known !== undefined) return known;
    const cls = byUri.get(uri);
    if (cls === undefined || seen.has(uri)) return false;
    const next = new Set([...seen, uri]);
    const result =
      cls.instanceCount > 0 ||
      typedInData.has(uri) ||
      cls.subclasses.some((sub) => hasThings(sub, next));
    populated.set(uri, result);
    return result;
  };
  const samples: ClassSample[] = [];
  const empty: string[] = [];
  for (const ontology of ontologies) {
    for (const cls of ontology.classes) {
      const nodes = readNodes(cls.instances);
      if (cls.instanceCount === 0 || nodes.length === 0) {
        if (!cls.isAbstract && !hasThings(cls.uri, new Set())) {
          empty.push(cls.uri);
        }
        continue;
      }
      const field = cls.properties.at(0);
      const ontologyProperty =
        field?.property.uri ?? ontology.property ?? anyProperty;
      if (ontologyProperty === undefined) continue;
      for (const node of nodes.slice(0, INSTANCES_PER_CLASS)) {
        samples.push({
          ontologyClass: cls.uri,
          prefix: ontology.prefix,
          node: node.uri,
          ontologyProperty,
          field: field?.name ?? "",
          search: cutText(node._meta.slots.label, MAX_SEARCH_TEXT),
        });
      }
    }
  }
  return { samples, empty };
}

/**
 * A selection of every field of `typeName` in `schema` and of every type
 * below it; a type already on the path is not expanded again, so the walk
 * ends. Required arguments come from `required`, by schema coordinate.
 */
function selectFrom(
  schema: GraphQLSchema,
  typeName: string,
  required: Readonly<Record<string, string>>,
  path: readonly string[] = [],
): string {
  const type = schema.getType(typeName);
  if (
    path.includes(typeName) ||
    !(isObjectType(type) || isInterfaceType(type))
  ) {
    return "{ __typename }";
  }
  const fields = Object.values(type.getFields()).map((field) => {
    const coordinate = `${typeName}.${field.name}`;
    const needs = field.args.some(
      (arg) => isNonNullType(arg.type) && arg.defaultValue === undefined,
    );
    const args = needs ? (required[coordinate] ?? "") : "";
    const named = getNamedType(field.type);
    return isLeafType(named)
      ? `${field.name}${args}`
      : `${field.name}${args} ${selectFrom(schema, named.name, required, [...path, typeName])}`;
  });
  return `{ ${fields.join(" ")} }`;
}

/** Every contract field reachable from one thing and from its class. */
function thingQuery(contract: GraphQLSchema, sample: ClassSample): string {
  const required = {
    "EntityMeta.field": `(name: ${JSON.stringify(sample.field)})`,
  };
  return `{ node(id: ${JSON.stringify(sample.node)}) ${selectFrom(contract, "Node", required, ["Query"])} ontologyClass(uri: ${JSON.stringify(sample.ontologyClass)}) ${selectFrom(contract, "OntologyClass", required, ["Query"])} }`;
}

/**
 * Ask the two questions of a served schema.
 *
 * @param schema - The schema a provider serves.
 * @param execute - How an operation reaches it.
 * @param prefixes - The prefixes to name things with.
 * @param typedInData - The classes the data gives things, named or not (a
 *   blank node of an embeddable class is no instance in the schema).
 * @returns The check's outcome.
 * @note Impure — runs one operation per sampled thing through `execute`.
 */
export async function checkServedSchema(
  schema: GraphQLSchema,
  execute: ConformanceExecute,
  prefixes: Readonly<Record<string, string>>,
  typedInData: ReadonlySet<string> = new Set(),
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

  const { ontologies, errors } = await readOntologies(execute);
  const findings: CheckFinding[] = errors.map((message) => ({
    severity: "failure",
    message,
  }));
  const { samples, empty } = samplesOf(ontologies, typedInData);
  const name = (iri: string): string => compactUri(iri, prefixes);
  const first = samples[0];
  for (const cls of empty) {
    findings.push({
      severity: "warning",
      thing: name(cls),
      message: "is a class with no things",
    });
  }
  if (first !== undefined) {
    for (const message of await checkContractFields(execute, first)) {
      findings.push({ severity: "failure", message });
    }
  }
  const contract = buildSchema(readContractSdl());
  for (const sample of samples) {
    const answer = await execute(thingQuery(contract, sample));
    const problems = [
      ...(answer.errors ?? []).map((error) => error.message),
      ...(answer.data?.node === null || answer.data?.node === undefined
        ? ["node(id:) found nothing"]
        : []),
    ];
    for (const message of problems) {
      findings.push({
        severity: "failure",
        thing: name(sample.node),
        message: `${name(sample.ontologyClass)}: ${message}`,
      });
    }
  }
  const classes = new Set(samples.map((sample) => sample.ontologyClass)).size;
  return {
    id: "contract",
    status: findings.some((f) => f.severity === "failure") ? "fail" : "pass",
    summary: `the schema satisfies the contract; every contract field was asked of ${samples.length} thing(s), up to ${INSTANCES_PER_CLASS} in each of ${classes} class(es)`,
    findings,
  };
}

/** Whether a compile failure is the engine refusing a shape. */
function shapeRefusal(error: unknown): string[] | undefined {
  const diagnostics = (error as { diagnostics?: unknown }).diagnostics;
  if (!Array.isArray(diagnostics)) return undefined;
  const errors = (
    diagnostics as { severity: string; code: string; message: string }[]
  ).filter((d) => d.severity === "error");
  const isShape = (d: { code: string; message: string }): boolean =>
    ["V017", "V018", "V019"].includes(d.code) || /\bshape\b/i.test(d.message);
  return errors.length > 0 && errors.every(isShape)
    ? errors.map((d) => `${d.code}: ${d.message}`)
    : undefined;
}

/** What the contract check hands on. */
export interface ContractOutcome {
  readonly step: CheckStep;
  /** The booted session, for the shapes check; the caller disposes it. */
  readonly session?: StoreSession;
  /** Why the engine refused a shape, when that stopped the build. */
  readonly shapeRefusal?: readonly string[];
  /** A pack this check built that nothing points at: remove it after. */
  readonly discard?: string;
}

/**
 * Build the packages and ask the two questions.
 *
 * @param packages - The packages the first check found (every file parses).
 * @param configPrefixes - The configuration's prefixes.
 * @param cwd - The project directory, to keep the pack it points at.
 * @param typedInData - The classes the data gives things.
 * @returns The check's outcome, the booted session, a shape refusal, and a
 *   pack to remove.
 * @note Impure — builds a pack into the cache, boots it, runs queries.
 */
export async function checkContract(
  packages: readonly FoundPackage[],
  configPrefixes: Readonly<Record<string, string>> | undefined,
  cwd: string,
  typedInData: ReadonlySet<string>,
): Promise<ContractOutcome> {
  const inputs = packages.flatMap((found) => found.sources);
  const prefixes = buildPackPrefixes(inputs, configPrefixes);
  let session: StoreSession;
  let discard: string | undefined;
  try {
    const built = await buildPack(inputs, {
      name: BIN_NAME,
      version: VERSION,
      sourceRef: sourceRefOf(packages),
      prefixes,
      stories: packages.flatMap((found) => found.stories),
    });
    discard =
      !built.reused && readActivePack(cwd) !== built.contentHash
        ? built.dir
        : undefined;
    session = await readPack(built.dir);
  } catch (error) {
    if (discard !== undefined)
      rmSync(discard, { recursive: true, force: true });
    const refusal = shapeRefusal(error);
    if (refusal !== undefined) {
      return {
        step: {
          id: "contract",
          status: "skip",
          summary: "skipped: the engine cannot compile the shapes",
          findings: [],
        },
        shapeRefusal: refusal,
      };
    }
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
      typedInData,
    ),
    session,
    ...(discard === undefined ? {} : { discard }),
  };
}
