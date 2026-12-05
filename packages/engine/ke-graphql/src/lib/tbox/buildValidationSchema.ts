// =============================================================================
// The validation report in GraphQL: Query.validation and
// EntityMeta.violations.
//
// One source: every resolver reads the store's own recorded validation run
// (`store.validation`, the run the store also writes into its validation
// graph). Nothing here validates. The run is indexed once — by focus node and
// by source shape — and the index is kept for as long as the run itself.
// =============================================================================

import {
  describeValidationResult,
  type ShapeDescription,
  type ShapesDescription,
  type Store,
  type ValidationReport,
  type ValidationResult,
} from "@canonical/ke";
import {
  GraphQLBoolean,
  GraphQLEnumType,
  type GraphQLFieldConfig,
  type GraphQLFieldConfigArgumentMap,
  GraphQLInt,
  type GraphQLInterfaceType,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLString,
} from "graphql";
import { toConnection } from "../resolver/index.js";
import {
  CONNECTION_ARGS,
  type CompilerContext,
  DEFAULT_LANG,
  type EntityValue,
  LANG_ARGS,
  type MappedIR,
  SH,
} from "../shared/index.js";

/** One result of the run, with the key its cursor encodes. */
interface Entry {
  uri: string;
  result: ValidationResult;
}

/** A shape at least one result names. */
interface BrokenShape {
  key: string;
  entries: Entry[];
  run: ValidationReport;
}

/** The run, indexed. */
interface RunIndex {
  entries: Entry[];
  byFocus: Map<string, Entry[]>;
  byShape: Map<string, BrokenShape>;
}

/** What a resolver of this module hands to the next as its parent. */
interface ReportValue {
  run: ValidationReport;
}

const SEVERITY_NAMES = ["Violation", "Warning", "Info"] as const;

/** The Severity enum value of a severity IRI. */
const severityOf = (iri: string): string => {
  const name = SEVERITY_NAMES.find((candidate) => iri === `${SH}${candidate}`);
  return name ? name.toUpperCase() : "OTHER";
};

/** How severe a severity is, Violation first. */
const rank = (iri: string): number => {
  const index = SEVERITY_NAMES.findIndex((name) => iri === `${SH}${name}`);
  return index < 0 ? SEVERITY_NAMES.length : index;
};

/** The most severe severity among a shape's results. */
const worstOf = (shape: BrokenShape): string =>
  shape.entries
    .map((entry) => entry.result.severity)
    .sort((a, b) => rank(a) - rank(b))[0] as string;

/** A term in the N-Triples form shape keys use. */
const keyOf = (term: ValidationResult["sourceShape"]): string =>
  term.termType === "NamedNode" ? `<${term.value}>` : `_:${term.value}`;

const indexes = new WeakMap<ValidationReport, RunIndex>();

/** Index a run by focus and by shape, once per run. */
const indexRun = (run: ValidationReport): RunIndex => {
  const cached = indexes.get(run);
  if (cached) {
    return cached;
  }
  const entries = run.results.map((result, index) => ({
    uri: `result:${index}`,
    result,
  }));
  const byFocus = new Map<string, Entry[]>();
  const byShape = new Map<string, BrokenShape>();
  for (const entry of entries) {
    const { focus, sourceShape } = entry.result;
    if (focus.termType === "NamedNode") {
      byFocus.set(focus.value, [...(byFocus.get(focus.value) ?? []), entry]);
    }
    const key = keyOf(sourceShape);
    const shape = byShape.get(key) ?? { key, entries: [], run };
    shape.entries.push(entry);
    byShape.set(key, shape);
  }
  const index = { entries, byFocus, byShape };
  indexes.set(run, index);
  return index;
};

const descriptions = new WeakMap<
  ValidationReport,
  Promise<ShapesDescription>
>();

/**
 * The description of the shapes the run was read from, once per run.
 *
 * @note Impure — asks the store to describe its shapes.
 */
const describeFor = (
  run: ValidationReport,
  store: Store,
): Promise<ShapesDescription> => {
  let description = descriptions.get(run);
  if (!description) {
    description = store.describeShapes({ profile: run.profile });
    descriptions.set(run, description);
  }
  return description;
};

/** The arguments of a results connection. */
interface ResultArgs {
  first?: number | null;
  after?: string | null;
  last?: number | null;
  before?: string | null;
  severity?: string | null;
  shape?: string | null;
  focus?: string | null;
}

const RESULT_ARGS: GraphQLFieldConfigArgumentMap = { ...CONNECTION_ARGS };

/**
 * Build the GraphQL types of the validation report: the root field
 * `validation`, and the `violations` field `EntityMeta` carries.
 */
export default function buildValidationSchema(
  mapped: MappedIR,
  options: {
    nodeInterface: GraphQLInterfaceType;
    classProperty: GraphQLObjectType;
    pageInfo: GraphQLObjectType;
    explicit: boolean;
  },
): {
  queryField: GraphQLFieldConfig<unknown, CompilerContext>;
  violationsField: GraphQLFieldConfig<EntityValue, CompilerContext>;
} {
  const prefixes = Object.fromEntries(
    [...mapped.namespaces.values()].map((ns) => [ns.prefix, ns.uri]),
  );

  /**
   * The entries a reader may see. Under mode "explicit" a result whose
   * focus is not a served entity is counted and not listed.
   *
   * @note Impure — loads the focus entities through the context's loader.
   */
  const visible = async (
    entries: Entry[],
    ctx: CompilerContext,
  ): Promise<Entry[]> => {
    if (!options.explicit) {
      return entries;
    }
    const named = entries.filter(
      (e) => e.result.focus.termType === "NamedNode",
    );
    const loaded = await ctx.entityLoader.loadMany(
      named.map((e) => e.result.focus.value),
    );
    return named.filter((_, index) => {
      const entity = loaded[index];
      return entity !== null && !(entity instanceof Error);
    });
  };

  const severity = new GraphQLEnumType({
    name: "Severity",
    description: "The severity of a validation result.",
    values: {
      VIOLATION: { description: "sh:Violation" },
      WARNING: { description: "sh:Warning" },
      INFO: { description: "sh:Info" },
      OTHER: { description: "A severity SHACL does not define." },
    },
  });

  const filterBy = (entries: Entry[], wanted: string | null | undefined) =>
    wanted
      ? entries.filter((e) => severityOf(e.result.severity) === wanted)
      : entries;

  const validationResult = new GraphQLObjectType<Entry, CompilerContext>({
    name: "ValidationResult",
    description:
      "One SHACL validation result: a constraint a focus node fails. The same result is a sh:ValidationResult in the store's validation graph.",
    fields: () => ({
      focus: {
        type: options.nodeInterface,
        description:
          "The entity the result is about. Null for a blank node or a node this schema does not serve.",
        resolve: (e, _args, ctx) =>
          e.result.focus.termType === "NamedNode"
            ? ctx.entityLoader.load(e.result.focus.value)
            : null,
      },
      focusUri: {
        type: GraphQLString,
        description: "The focus node's IRI; null for a blank node.",
        resolve: (e) =>
          e.result.focus.termType === "NamedNode" ? e.result.focus.value : null,
      },
      path: {
        type: GraphQLString,
        description:
          "The result path in SPARQL syntax with prefixed names; null for a constraint on the node itself.",
        resolve: (e) =>
          describeValidationResult(e.result, { prefixes }).property ?? null,
      },
      property: {
        type: options.classProperty,
        description:
          "The field the result is about, when the path is one property of the focus's class.",
        resolve: async (e, _args, ctx) => {
          const { focus, path } = e.result;
          if (focus.termType !== "NamedNode" || path?.kind !== "predicate") {
            return null;
          }
          const entity = await ctx.entityLoader.load(focus.value);
          // A loaded entity's typename is always a compiled type.
          const node = entity
            ? mapped.ir.classes.get(
                mapped.nameMap.toOWL(entity.typename) as string,
              )
            : undefined;
          return node?.allProperties.includes(path.iri)
            ? { propertyUri: path.iri, classUri: node.uri }
            : null;
        },
      },
      value: {
        type: GraphQLString,
        description:
          "The value that caused the result, as its lexical form or IRI; null when the constraint names none or it is a blank node.",
        resolve: (e) =>
          e.result.value && e.result.value.termType !== "BlankNode"
            ? e.result.value.value
            : null,
      },
      component: {
        type: new GraphQLNonNull(GraphQLString),
        description: "IRI of the constraint component.",
        resolve: (e) => e.result.component,
      },
      severity: {
        type: new GraphQLNonNull(severity),
        resolve: (e) => severityOf(e.result.severity),
      },
      sourceShape: {
        type: new GraphQLNonNull(GraphQLString),
        description:
          "The shape that declares the constraint: `<iri>`, or `_:label` for a blank node (stable within one load).",
        resolve: (e) => keyOf(e.result.sourceShape),
      },
      message: {
        type: new GraphQLNonNull(GraphQLString),
        args: LANG_ARGS,
        description:
          "The shape's sh:message, else a sentence that names the thing and the property.",
        resolve: (e, args: { lang?: string | null }) =>
          describeValidationResult(e.result, {
            prefixes,
            lang: args.lang ?? DEFAULT_LANG,
          }).message,
      },
    }),
  });

  const edge = new GraphQLObjectType<{ node: Entry; cursor: string }>({
    name: "ValidationResultEdge",
    fields: {
      node: { type: new GraphQLNonNull(validationResult) },
      cursor: { type: new GraphQLNonNull(GraphQLString) },
    },
  });

  const connection = new GraphQLObjectType({
    name: "ValidationResultConnection",
    fields: {
      edges: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(edge))),
      },
      pageInfo: { type: new GraphQLNonNull(options.pageInfo) },
    },
  });

  const target = new GraphQLObjectType<{ kind: string; value: string }>({
    name: "ShapeTarget",
    description: "How a shape selects its focus nodes.",
    fields: {
      kind: {
        type: new GraphQLNonNull(GraphQLString),
        description:
          "class, node, subjectsOf, objectsOf, where or explicit, as SHACL names them.",
      },
      value: {
        type: new GraphQLNonNull(GraphQLString),
        description:
          "The class, node or predicate IRI; for where and explicit, the shape.",
      },
    },
  });

  /**
   * The shape's description and, for a property shape, the node shape it
   * belongs to.
   *
   * @note Impure — asks the store to describe its shapes, once per run.
   */
  const placeShape = async (
    shape: BrokenShape,
    ctx: CompilerContext,
  ): Promise<{ own?: ShapeDescription; owner?: ShapeDescription }> => {
    const description = await describeFor(shape.run, await ctx.store);
    const own = description.shapes.find((s) => s.key === shape.key);
    const owner = description.shapes.find((s) =>
      s.properties.includes(shape.key),
    );
    return { own, owner };
  };

  const validationShape = new GraphQLObjectType<BrokenShape, CompilerContext>({
    name: "ValidationShape",
    description: "A shape the store breaks: at least one result names it.",
    fields: () => ({
      shape: {
        type: new GraphQLNonNull(GraphQLString),
        description:
          "The shape: `<iri>`, or `_:label` for a blank node (stable within one load).",
        resolve: (s) => s.key,
      },
      nodeShape: {
        type: GraphQLString,
        description:
          "The node shape it belongs to through sh:property, for a property shape.",
        resolve: async (s, _args, ctx) =>
          (await placeShape(s, ctx)).owner?.key ?? null,
      },
      targets: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(target))),
        description:
          "What the shape targets; for a property shape, what its node shape targets.",
        resolve: async (s, _args, ctx) => {
          const { own, owner } = await placeShape(s, ctx);
          const targets = own?.targets.length
            ? own.targets
            : // A shape a result names has targets of its own, or belongs
              // to a node shape through sh:property.
              (owner as ShapeDescription).targets;
          return targets.map((t) => ({
            kind: t.kind,
            value:
              t.kind === "class"
                ? t.class
                : t.kind === "node"
                  ? t.node.value
                  : t.kind === "subjectsOf" || t.kind === "objectsOf"
                    ? t.predicate
                    : t.shape,
          }));
        },
      },
      severity: {
        type: new GraphQLNonNull(severity),
        description: "The most severe severity among its results.",
        resolve: (s) => severityOf(worstOf(s)),
      },
      resultCount: {
        type: new GraphQLNonNull(GraphQLInt),
        resolve: (s) => s.entries.length,
      },
      results: {
        type: new GraphQLNonNull(connection),
        args: RESULT_ARGS,
        description: "The results that name this shape: which things break it.",
        resolve: async (s, args: ResultArgs, ctx) =>
          toConnection(await visible(s.entries, ctx), args, true),
      },
    }),
  });

  const report = new GraphQLObjectType<ReportValue, CompilerContext>({
    name: "ValidationReport",
    description:
      "The SHACL validation report of the store this schema serves: the store's latest validation run, which its validation graph also holds.",
    fields: () => ({
      violationFree: {
        type: new GraphQLNonNull(GraphQLBoolean),
        description:
          "True when no result is at sh:Violation severity. Warnings and infos never make a store broken; this, not `conforms`, is what decides whether the data is valid.",
        resolve: (r) =>
          !r.run.results.some((result) => result.severity === `${SH}Violation`),
      },
      conforms: {
        type: new GraphQLNonNull(GraphQLBoolean),
        description:
          "SHACL's own verdict: under SHACL 1.2 it is false as soon as there is any result, a warning or an info included. See `violationFree`.",
        resolve: (r) => r.run.conforms,
      },
      profile: {
        type: new GraphQLNonNull(GraphQLString),
        description: "The SHACL version the shapes were read under.",
        resolve: (r) => r.run.profile,
      },
      resultCount: {
        type: new GraphQLNonNull(GraphQLInt),
        args: { severity: { type: severity } },
        resolve: (r, args: { severity?: string | null }) =>
          filterBy(indexRun(r.run).entries, args.severity).length,
      },
      results: {
        type: new GraphQLNonNull(connection),
        args: {
          ...RESULT_ARGS,
          severity: { type: severity },
          shape: {
            type: GraphQLString,
            description: "A shape, as `sourceShape` spells it.",
          },
          focus: { type: GraphQLString, description: "A focus node's IRI." },
        },
        description:
          "The results in report order: by focus node, path, component, value and shape.",
        resolve: async (r, args: ResultArgs, ctx) => {
          const index = indexRun(r.run);
          let entries = args.focus
            ? (index.byFocus.get(args.focus) ?? [])
            : index.entries;
          if (args.shape) {
            entries = entries.filter(
              (e) => keyOf(e.result.sourceShape) === args.shape,
            );
          }
          return toConnection(
            await visible(filterBy(entries, args.severity), ctx),
            args,
            true,
          );
        },
      },
      shapes: {
        type: new GraphQLNonNull(
          new GraphQLList(new GraphQLNonNull(validationShape)),
        ),
        args: { severity: { type: severity } },
        description:
          "The shapes the store breaks: most results first, then the most severe; with `severity`, those whose most severe result has it.",
        resolve: (r, args: { severity?: string | null }) =>
          [...indexRun(r.run).byShape.values()]
            .filter(
              (s) => !args.severity || severityOf(worstOf(s)) === args.severity,
            )
            .sort(
              (a, b) =>
                b.entries.length - a.entries.length ||
                rank(worstOf(a)) - rank(worstOf(b)) ||
                (a.key < b.key ? -1 : 1),
            ),
      },
      shape: {
        type: validationShape,
        args: { id: { type: new GraphQLNonNull(GraphQLString) } },
        description:
          "One broken shape, as `sourceShape` spells it; null when no result names it.",
        resolve: (r, args: { id: string }) =>
          indexRun(r.run).byShape.get(args.id) ?? null,
      },
    }),
  });

  return {
    queryField: {
      type: report,
      description:
        'The SHACL validation report of the store. Null when the store does not validate itself (ke\'s `validation` option is "off").',
      resolve: async (_parent, _args, ctx) => {
        const run = (await ctx.store).validation;
        return run ? { run } : null;
      },
    },
    violationsField: {
      type: new GraphQLList(new GraphQLNonNull(validationResult)),
      args: { severity: { type: severity } },
      description:
        "The validation results whose focus is this entity, in report order. Empty on an embedded value; null when the store does not validate itself.",
      resolve: async (parent, args: { severity?: string | null }, ctx) => {
        const run = (await ctx.store).validation;
        if (!run) {
          return null;
        }
        const entries = parent.uri
          ? (indexRun(run).byFocus.get(parent.uri) ?? [])
          : [];
        return filterBy(entries, args.severity);
      },
    },
  };
}
