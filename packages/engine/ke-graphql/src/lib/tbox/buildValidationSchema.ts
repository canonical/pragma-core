// =============================================================================
// The validation report in GraphQL: Query.validation and
// EntityMeta.violations.
//
// One source: every resolver reads the store's own recorded validation run
// (`store.validation`, the run the store also writes into its validation
// graph). Nothing here validates. A result is known by the IRI the store
// minted for it, which is also its cursor, and a shape by its stable
// identity, so the report reads the same in data, RDF and GraphQL and pages
// the same from one store to the next over the same data. Under mode "explicit" the report is cut down to
// what the schema exposes before anything is counted.
// =============================================================================

import {
  describeValidationResult,
  type ShapeDescription,
  type ShapesDescription,
  type ShapeTarget,
  type ValidationReport,
  type ValidationResult,
} from "@canonical/ke";
import {
  GraphQLBoolean,
  GraphQLEnumType,
  type GraphQLFieldConfig,
  GraphQLID,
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
  resolveLang,
  SH,
} from "../shared/index.js";

/** One result of the run; its cursor is the IRI the store minted for it. */
interface Entry {
  uri: string;
  result: ValidationResult;
}

/** A shape at least one result names. */
interface BrokenShape {
  id: string;
  entries: Entry[];
  run: ValidationReport;
}

/** The results a reader may see, indexed. */
interface RunIndex {
  run: ValidationReport;
  /** Whether mode "explicit" hid any result. */
  hidden: boolean;
  entries: Entry[];
  byFocus: Map<string, Entry[]>;
  byShape: Map<string, BrokenShape>;
}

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
    .reduce((worst, severity) =>
      rank(severity) < rank(worst) ? severity : worst,
    );

/** Index results by focus and by shape. Pure. */
const indexResults = (
  run: ValidationReport,
  results: readonly ValidationResult[],
): RunIndex => {
  const entries = results.map((result) => ({
    // A recorded run's results carry the IRIs the store minted.
    uri: result.id as string,
    result,
  }));
  const byFocus = new Map<string, Entry[]>();
  const byShape = new Map<string, BrokenShape>();
  for (const entry of entries) {
    const { focus, sourceShapeId } = entry.result;
    if (focus.termType === "NamedNode") {
      byFocus.set(focus.value, [...(byFocus.get(focus.value) ?? []), entry]);
    }
    const shape = byShape.get(sourceShapeId) ?? {
      id: sourceShapeId,
      entries: [],
      run,
    };
    shape.entries.push(entry);
    byShape.set(sourceShapeId, shape);
  }
  return {
    run,
    hidden: results.length < run.results.length,
    entries,
    byFocus,
    byShape,
  };
};

const fullIndexes = new WeakMap<ValidationReport, RunIndex>();
const visibleIndexes = new WeakMap<
  CompilerContext,
  WeakMap<ValidationReport, Promise<RunIndex>>
>();
const descriptions = new WeakMap<
  ValidationReport,
  Promise<ShapesDescription>
>();

/** The arguments a severity filter takes. */
const SEVERITY_ARG = "severity";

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
    /** Whether a class is projected into the schema (the TBox's own test). */
    isProjected: (classUri: string) => boolean;
  },
): {
  queryField: GraphQLFieldConfig<unknown, CompilerContext>;
  violationsField: GraphQLFieldConfig<EntityValue, CompilerContext>;
} {
  const prefixes = Object.fromEntries(
    [...mapped.namespaces.values()].map((ns) => [ns.prefix, ns.uri]),
  );

  /**
   * The run as a reader may see it. Under mode "explicit" only results
   * whose focus is a served entity remain, before anything is counted.
   *
   * @note Impure — loads the focus entities through the context's loader.
   */
  const indexFor = (
    run: ValidationReport,
    ctx: CompilerContext,
  ): Promise<RunIndex> => {
    if (!options.explicit) {
      let index = fullIndexes.get(run);
      if (!index) {
        index = indexResults(run, run.results);
        fullIndexes.set(run, index);
      }
      return Promise.resolve(index);
    }
    const perContext = visibleIndexes.get(ctx) ?? new WeakMap();
    visibleIndexes.set(ctx, perContext);
    let index = perContext.get(run);
    if (!index) {
      const named = run.results.filter(
        (result) => result.focus.termType === "NamedNode",
      );
      index = ctx.entityLoader
        .loadMany(named.map((result) => result.focus.value))
        .then((loaded) =>
          indexResults(
            run,
            named.filter((_, i) => {
              const entity = loaded[i];
              return entity !== null && !(entity instanceof Error);
            }),
          ),
        );
      perContext.set(run, index);
    }
    return index;
  };

  /**
   * The description of the shapes the run was read from, once per run.
   *
   * @note Impure — asks the store to describe its shapes.
   */
  const describeFor = (
    run: ValidationReport,
    ctx: CompilerContext,
  ): Promise<ShapesDescription> => {
    let description = descriptions.get(run);
    if (!description) {
      // Kept before the first await, so concurrent resolvers share one read.
      description = Promise.resolve(ctx.store).then((store) =>
        store.describeShapes({ profile: run.profile }),
      );
      descriptions.set(run, description);
    }
    return description;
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
      "One SHACL validation result: a constraint a focus node fails. The same result is a sh:ValidationResult in the store's validation graph, under the IRI `id`.",
    fields: () => ({
      id: {
        type: new GraphQLNonNull(GraphQLID),
        description:
          "The result's IRI in the store's validation graph: the same in every store made from the same data, and the cursor that pages it.",
        resolve: (e) => e.uri,
      },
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
          "The stable identity of the shape that declares the constraint: its IRI, or `urn:ke:shape:<digest>` for a blank-node shape.",
        resolve: (e) => e.result.sourceShapeId,
      },
      message: {
        type: new GraphQLNonNull(GraphQLString),
        args: LANG_ARGS,
        description:
          "The shape's sh:message (its placeholders filled), else a sentence that names the thing and the property.",
        resolve: (e, args: { lang?: string | null }) =>
          describeValidationResult(e.result, {
            prefixes,
            lang: resolveLang(args),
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
          "The class, node or predicate IRI; for where and explicit, the shape's stable identity.",
      },
    },
  });

  /** A target as GraphQL spells it: one bare IRI or identity, whatever the kind. */
  const spellTarget = (t: ShapeTarget) => ({
    kind: t.kind,
    value:
      t.kind === "class"
        ? t.class
        : t.kind === "node"
          ? t.node.value
          : t.kind === "subjectsOf" || t.kind === "objectsOf"
            ? t.predicate
            : t.shape,
  });

  /** Whether a target may be shown: under "explicit", no unexposed class and no node. */
  const showTarget = (t: ShapeTarget): boolean =>
    !options.explicit ||
    (t.kind === "class" ? options.isProjected(t.class) : t.kind !== "node");

  /**
   * The shape's description and, for a property shape, the node shape it
   * belongs to.
   *
   * @note Impure — asks the store to describe its shapes, once per run.
   */
  const placeShape = async (
    shape: BrokenShape,
    ctx: CompilerContext,
  ): Promise<{ own: ShapeDescription; owner?: ShapeDescription }> => {
    const description = await describeFor(shape.run, ctx);
    // Every shape a result names is described with the same shapes.
    const own = description.shapes.find(
      (s) => s.id === shape.id,
    ) as ShapeDescription;
    const owner = description.shapes.find((s) =>
      s.properties.includes(own.key),
    );
    return { own, owner };
  };

  /** Broken shapes in report order: most results first, then the most severe, then by identity. */
  const sortShapes = (shapes: BrokenShape[]): BrokenShape[] =>
    [...shapes].sort(
      (a, b) =>
        b.entries.length - a.entries.length ||
        rank(worstOf(a)) - rank(worstOf(b)) ||
        Number(a.id > b.id) - Number(a.id < b.id),
    );

  const validationShape = new GraphQLObjectType<BrokenShape, CompilerContext>({
    name: "ValidationShape",
    description: "A shape the store breaks: at least one result names it.",
    fields: () => ({
      shape: {
        type: new GraphQLNonNull(GraphQLString),
        description:
          "The shape's stable identity: its IRI, or `urn:ke:shape:<digest>` for a blank-node shape. The same on every load.",
        resolve: (s) => s.id,
      },
      nodeShape: {
        type: GraphQLString,
        description:
          "The identity of the node shape it belongs to through sh:property, for a property shape.",
        resolve: async (s, _args, ctx) =>
          (await placeShape(s, ctx)).owner?.id ?? null,
      },
      targets: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(target))),
        description:
          'What the shape targets; for a property shape, what its node shape targets. Under mode "explicit", no unexposed class and no node.',
        resolve: async (s, _args, ctx) => {
          const { own, owner } = await placeShape(s, ctx);
          // A shape a result names has targets of its own, or belongs to a
          // node shape through sh:property.
          const targets = own.targets.length
            ? own.targets
            : (owner as ShapeDescription).targets;
          return targets.filter(showTarget).map(spellTarget);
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
        args: CONNECTION_ARGS,
        description: "The results that name this shape: which things break it.",
        resolve: (s, args: ResultArgs) => toConnection(s.entries, args, true),
      },
    }),
  });

  const report = new GraphQLObjectType<RunIndex, CompilerContext>({
    name: "ValidationReport",
    description:
      "The SHACL validation report of the store this schema serves: the validation run the store recorded when it was made, which its validation graph also holds.",
    fields: () => ({
      error: {
        type: GraphQLString,
        description:
          'Why the run could not complete; null when it completed. It is non-null when the shapes could be read but the run failed (a SPARQL constraint reporting ?failure, a query the store refuses, a platform without the crypto.subtle that computes the ids), or when this schema serves a store other than the one it was compiled from. A shape that cannot be read at all refuses the compile instead, so no schema compiled from that store serves its failure. A failed run has no results, is not violation-free and does not conform. Under mode "explicit" the reason is withheld, since it names shapes.',
        resolve: (r) =>
          r.run.error === undefined
            ? null
            : options.explicit
              ? "The validation run could not complete."
              : r.run.error,
      },
      violationFree: {
        type: GraphQLBoolean,
        description:
          'True when the run completed and no result is at sh:Violation. Warnings and infos never make a store broken; this, not `conforms`, is what decides whether the data is valid. Null only under mode "explicit", when a result is hidden: the schema does not claim a store is free of what it does not show. Never null in any other mode.',
        resolve: (r) =>
          r.hidden
            ? null
            : r.run.error === undefined &&
              !r.entries.some((e) => e.result.severity === `${SH}Violation`),
      },
      conforms: {
        type: GraphQLBoolean,
        description:
          'SHACL\'s own verdict: under SHACL 1.2 it is false as soon as there is any result, a warning or an info included. See `violationFree`. Null only under mode "explicit", when a result is hidden; never null in any other mode.',
        resolve: (r) =>
          r.hidden ? null : r.run.error === undefined && r.entries.length === 0,
      },
      profile: {
        type: new GraphQLNonNull(GraphQLString),
        description: "The SHACL version the shapes were read under.",
        resolve: (r) => r.run.profile,
      },
      resultCount: {
        type: new GraphQLNonNull(GraphQLInt),
        args: { [SEVERITY_ARG]: { type: severity } },
        resolve: (r, args: ResultArgs) =>
          filterBy(r.entries, args.severity).length,
      },
      results: {
        type: new GraphQLNonNull(connection),
        args: {
          ...CONNECTION_ARGS,
          [SEVERITY_ARG]: { type: severity },
          shape: {
            type: GraphQLString,
            description:
              "A shape's stable identity, as `sourceShape` spells it.",
          },
          focus: { type: GraphQLString, description: "A focus node's IRI." },
        },
        description:
          "The results in report order: by focus node, path, component, value and shape. Cursors are the results' IRIs.",
        resolve: (r, args: ResultArgs) => {
          let entries = args.focus
            ? (r.byFocus.get(args.focus) ?? [])
            : r.entries;
          if (args.shape) {
            entries = entries.filter(
              (e) => e.result.sourceShapeId === args.shape,
            );
          }
          return toConnection(filterBy(entries, args.severity), args, true);
        },
      },
      shapes: {
        type: new GraphQLNonNull(
          new GraphQLList(new GraphQLNonNull(validationShape)),
        ),
        args: { [SEVERITY_ARG]: { type: severity } },
        description:
          "The shapes the store breaks: most results first, then the most severe, then by identity; with `severity`, those whose most severe result has it.",
        resolve: (r, args: ResultArgs) =>
          sortShapes(
            [...r.byShape.values()].filter(
              (s) => !args.severity || severityOf(worstOf(s)) === args.severity,
            ),
          ),
      },
      shape: {
        type: validationShape,
        args: { id: { type: new GraphQLNonNull(GraphQLString) } },
        description:
          "One broken shape, by its stable identity; null when no result names it.",
        resolve: (r, args: { id: string }) => r.byShape.get(args.id) ?? null,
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
        return run ? indexFor(run, ctx) : null;
      },
    },
    violationsField: {
      type: new GraphQLList(new GraphQLNonNull(validationResult)),
      args: { [SEVERITY_ARG]: { type: severity } },
      description:
        "The validation results whose focus is this entity, in report order. Empty on an embedded value; null when the store does not validate itself.",
      resolve: async (parent, args: ResultArgs, ctx) => {
        const run = (await ctx.store).validation;
        if (!run) {
          return null;
        }
        const index = await indexFor(run, ctx);
        const entries = parent.uri ? (index.byFocus.get(parent.uri) ?? []) : [];
        return filterBy(entries, args.severity);
      },
    },
  };
}
