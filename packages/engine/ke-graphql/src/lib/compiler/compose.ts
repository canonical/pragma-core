// =============================================================================
// Pass 7 — Compose: SchemaPlan + TBox + extensions → GraphQLSchema
//
// The single place where graphql-js type objects are constructed (they are
// immutable once constructed). Field thunks resolve circular references;
// connection types are created on demand per base type; every interface and
// union gets resolveType reading EntityValue.typename; extensions (object or
// factory form) are validated (C001/C002); the composed schema runs
// validateSchema (C003) and is printed to SDL for the Relay compiler.
// =============================================================================

import {
  defaultFieldResolver,
  GraphQLBoolean,
  GraphQLDeferDirective,
  type GraphQLField,
  type GraphQLFieldConfig,
  type GraphQLFieldConfigArgumentMap,
  type GraphQLFieldConfigMap,
  type GraphQLFieldResolver,
  GraphQLFloat,
  GraphQLID,
  GraphQLInt,
  GraphQLInterfaceType,
  GraphQLList,
  type GraphQLNamedType,
  GraphQLNonNull,
  type GraphQLNullableOutputType,
  GraphQLObjectType,
  type GraphQLOutputType,
  type GraphQLScalarType,
  GraphQLSchema,
  GraphQLStreamDirective,
  GraphQLString,
  type GraphQLType,
  GraphQLUnionType,
  getNamedType,
  introspectionTypes,
  isInputObjectType,
  isInterfaceType,
  isObjectType,
  isUnionType,
  printSchema,
  printType,
  specifiedDirectives,
  specifiedScalarTypes,
  validateSchema,
} from "graphql";
import {
  GATED_FIELDS,
  type GateMarker,
  refusalError,
  storeRefusal,
  UNGATED_ROOTS,
} from "../gate/index.js";
import {
  CONNECTION_ARGS,
  type CompilerContext,
  type Diagnostic,
  type EntityValue,
  LANG_ARGS,
  type PassResult,
  STRUCTURAL_META,
  STRUCTURAL_URI,
} from "../shared/index.js";
import { buildTBoxSchema } from "../tbox/index.js";
import { GRAPHQL_SCHEMA_SPEC } from "./constants.js";
import type { FieldPlan, SchemaPlan, TypeRef } from "./emit.js";
import freezeDeep from "./freezeDeep.js";
import type {
  FieldPrefixing,
  ProjectionMode,
  SchemaExtensions,
  SchemaExtensionsInput,
} from "./types.js";

const PHASE = "compose";

const SCALARS: Record<string, GraphQLScalarType> = {
  String: GraphQLString,
  Boolean: GraphQLBoolean,
  Int: GraphQLInt,
  Float: GraphQLFloat,
  ID: GraphQLID,
};

/**
 * Options for the composition pass (extensions, directives, validation).
 * Those that shape the schema are the resolved ones: no default is applied
 * here.
 */
export interface ComposeOptions {
  extensions?: SchemaExtensionsInput;
  incremental: boolean;
  /**
   * Skip validateSchema + printSchema (artifact boots: the schema is a
   * deterministic rebuild of an extraction that was validated when the
   * artifact was produced; the SDL is a build artifact, not a runtime need).
   */
  skipValidation?: boolean;
  /** Projection mode, stamped into the SDL provenance header. */
  mode: ProjectionMode;
  /** Provider identity, stamped into the SDL provenance header. */
  provider: string;
  /** Source revision, stamped into the SDL provenance header. */
  revision: string;
  /** Field-name prefixing policy, stamped into the SDL provenance header. */
  prefixing: FieldPrefixing;
  /** Serve the validation report. */
  validationReport: boolean;
}

/**
 * Encode one provenance value for the line-oriented `# key: value` header.
 *
 * `provider` and `revision` are free-form consumer strings — a CI variable, a
 * `git describe` result — and the header is not merely line-FORMATTED, it is
 * line-DELIMITED: its lines are GraphQL comments, and a comment runs to the
 * next line terminator. A value carrying LF or CR therefore does not just
 * look wrong, it ENDS the comment, and everything after it is parsed as SDL.
 * A revision of `1\ntype Evil { x: String }` would make the printed SDL describe
 * a type the executable schema does not have — an SDL disagreeing with its
 * own schema is the one failure the canonical SDL exists to prevent.
 *
 * The terminators are ESCAPED, not rejected. A stray newline in a CI variable
 * is a cosmetic mistake, and refusing the compile over one would be out of
 * proportion when the header stays complete, honest and diffable once the
 * value is escaped — the seven-line block is preserved either way, and the
 * operator can still read what was configured. The backslash is escaped
 * FIRST so the encoding stays unambiguous: a revision containing a literal
 * two-character `\n` reads back as `\\n`, distinct from an encoded newline.
 *
 * LF and CR are the whole hazard: GraphQL's LineTerminator is exactly those
 * two (U+2028/U+2029 are not line terminators there), so nothing else in a
 * value can close a comment. `mode` and `prefixing` are typed unions that
 * cannot carry either, and go through here anyway — the block's line count
 * should be a property of this builder, not of its callers' type discipline.
 */
const encodeHeaderValue = (value: string): string =>
  value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r");

/**
 * Build the provenance header prepended to the printed SDL. Pure.
 *
 * A banner line, then one `# key: value` line per provenance fact, in the
 * key set and order the schema contract fixes (graphql-schema-spec 1):
 * graphql-schema-spec, provider, mode, validated-store, revision — then
 * extra keys after the required block. Independent providers of the same
 * contract emit the same block, so two canonical SDLs diff line-for-line.
 *
 * `validated-store` is constant `false`: this compiler never promotes a
 * field to non-null from store validation — only the explicit
 * `nonNullOverrides` list and `graphql:nonNull` widen nullability. The
 * schema is the same whatever the store's validation mode.
 *
 * `prefixing` is stamped because the same ontology under a different
 * prefixing policy yields different field names — an SDL that omits it
 * cannot be conformance-checked against its source ontology.
 */
const buildProvenanceHeader = (options: ComposeOptions): string =>
  [
    "# ke-graphql · canonical SDL",
    `# graphql-schema-spec: ${GRAPHQL_SCHEMA_SPEC}`,
    `# provider: ${encodeHeaderValue(options.provider)}`,
    `# mode: ${encodeHeaderValue(options.mode)}`,
    "# validated-store: false",
    `# revision: ${encodeHeaderValue(options.revision)}`,
    `# prefixing: ${encodeHeaderValue(options.prefixing)}`,
    "",
    "",
  ].join("\n");

/**
 * Put the gate in the schema itself, so that any execution of it is gated,
 * not only executeLocal: every field that reads the store's data (each
 * root field but the report and the ontology roots, and a class's
 * instances) first asks whether the store can be served, and raises
 * STORE_NOT_CONFORMING when a store that enforces its shapes cannot. A
 * store in another mode is never refused, and a field that reads only the
 * definitions never waits for a lazy store.
 *
 * @note Impure — replaces the resolvers of the gated fields.
 */
const guardSchema = (schema: GraphQLSchema): void => {
  const query = schema.getQueryType() as GraphQLObjectType;
  for (const field of Object.values(query.getFields())) {
    if (!UNGATED_ROOTS.has(field.name)) {
      field.resolve = guard(field.resolve ?? defaultFieldResolver);
    }
  }
  for (const gated of GATED_FIELDS) {
    const [typeName, fieldName] = gated.split(".") as [string, string];
    // The TBox types are part of every compiled schema.
    const type = schema.getType(typeName) as GraphQLObjectType;
    const field = type.getFields()[fieldName] as GraphQLField<
      unknown,
      CompilerContext
    >;
    field.resolve = guard(
      field.resolve as GraphQLFieldResolver<unknown, CompilerContext>,
    );
  }
};

/**
 * A resolver that asks whether the store can be served before it runs
 * (see guardSchema). Also put on every extension
 * field of an entity type: its resolver is the consumer's, and may read the
 * store directly rather than through the sealed entity.
 */
const guard =
  <TSource>(
    resolve: GraphQLFieldResolver<TSource, CompilerContext>,
  ): GraphQLFieldResolver<TSource, CompilerContext> =>
  async (parent, args, ctx, info) => {
    const refusal = storeRefusal(await ctx.store);
    if (refusal) {
      throw refusalError(refusal, info.schema);
    }
    return resolve(parent, args, ctx, info);
  };

/**
 * Composition output: the schema (null on a C003 failure), its SDL, and what
 * the extensions define (see `CompilerResult.extensionDefinitions`). The
 * definitions are printed once the schema is constructed: they are `{}`
 * without extensions and when its construction or their printing threw, and
 * those of a refused compile when the schema was constructed and then found
 * invalid.
 */
export interface ComposedSchema {
  schema: GraphQLSchema | null;
  sdl: string;
  extensionDefinitions: Readonly<Record<string, string>>;
}

/** Orders entries by their key, in code unit order. */
const byKey = ([a]: [string, unknown], [b]: [string, unknown]): number =>
  Number(a > b) - Number(a < b);

/**
 * Add to `reached` every named type that `type` refers to: itself, and then
 * the interfaces, members, fields and arguments of each type added. A type
 * already in `reached` is not entered again, so the walk ends, and stops at
 * the types it is given.
 *
 * `isSkipped` leaves a field of an object type out of the walk.
 *
 * @note Impure — adds to `reached`.
 */
const collectNamedTypes = (
  type: GraphQLType,
  reached: Set<GraphQLNamedType>,
  isSkipped: (type: GraphQLObjectType, fieldName: string) => boolean,
): void => {
  const named = getNamedType(type);
  if (reached.has(named)) {
    return;
  }
  reached.add(named);
  if (isUnionType(named)) {
    for (const member of named.getTypes()) {
      collectNamedTypes(member, reached, isSkipped);
    }
  } else if (isInputObjectType(named)) {
    for (const field of Object.values(named.getFields())) {
      collectNamedTypes(field.type, reached, isSkipped);
    }
  } else if (isObjectType(named) || isInterfaceType(named)) {
    for (const implemented of named.getInterfaces()) {
      collectNamedTypes(implemented, reached, isSkipped);
    }
    for (const field of Object.values(named.getFields())) {
      if (isObjectType(named) && isSkipped(named, field.name)) {
        continue;
      }
      collectNamedTypes(field.type, reached, isSkipped);
      for (const argument of field.args) {
        collectNamedTypes(argument.type, reached, isSkipped);
      }
    }
  }
};

/**
 * What a set of extensions defines, by schema coordinate: under
 * `Type.field`, each field they add to a type of the schema, and under
 * `Type`, each type they bring with them. The fields come first, type after
 * type by name and those of one type in the order the extensions give them,
 * which is the order the schema has them in; the types follow, by name. A type is brought when a field of
 * an extension refers to it, directly or through another brought type, and
 * the schema would not have it without the extensions: `ownTypes` are the
 * ones it would have.
 *
 * Each definition is the text SDL prints for it. For a field that is its
 * description, its arguments with their defaults, its type and its
 * deprecation; for a type, all of its definition. It is everything of an
 * extension that an SDL says: what it does not say is left out, such as the
 * resolvers and the value behind the name of an enum member.
 */
const printExtensionDefinitions = (
  extensions: SchemaExtensions,
  ownTypes: ReadonlySet<GraphQLNamedType>,
): Record<string, string> => {
  const reached = new Set(ownTypes);
  const skipNoField = (): boolean => false;
  const fields: [string, string][] = [];
  for (const [typeName, added] of Object.entries(extensions).sort(byKey)) {
    for (const [fieldName, config] of Object.entries(added)) {
      // graphql prints a field only as part of a type: this one holds the
      // field alone, and its printed lines are those between the braces,
      // set in by two spaces.
      const holder = new GraphQLObjectType({
        name: typeName,
        fields: { [fieldName]: config },
      });
      const printed = printType(holder).split("\n").slice(1, -1);
      fields.push([
        `${typeName}.${fieldName}`,
        printed.map((line) => line.slice(2)).join("\n"),
      ]);
      for (const field of Object.values(holder.getFields())) {
        collectNamedTypes(field.type, reached, skipNoField);
        for (const argument of field.args) {
          collectNamedTypes(argument.type, reached, skipNoField);
        }
      }
    }
  }
  const brought = [...reached]
    .filter((type) => !ownTypes.has(type))
    .map((type): [string, string] => [type.name, printType(type)])
    .sort(byKey);
  return Object.fromEntries([...fields, ...brought]);
};

/**
 * Compose the executable GraphQLSchema from the SchemaPlan, the TBox schema,
 * and consumer extensions (Pass 7). Extension conflicts surface as C001/C002
 * diagnostics; validateSchema failures as C003. Pure construction — the
 * resulting schema performs I/O only when executed.
 */
export default function compose(
  plan: SchemaPlan,
  options: ComposeOptions,
): PassResult<ComposedSchema> {
  const diagnostics: Diagnostic[] = [];

  // ── shared structural types ──
  // The TBox branch is identity-based: tbox.isClassNode answers true only for
  // this build's own ClassNode instances (plus the owl:Class meta-node), so a
  // class arriving through a Node position — node(id:) with a class IRI, an
  // edge of the meta-class's instances connection — resolves to OntologyClass
  // while every ABox EntityValue keeps resolving through its typename.
  // (`tbox` is declared below; the closure only runs at execution time.)
  const resolveTypename = (value: unknown): string | undefined =>
    tbox.isClassNode(value)
      ? "OntologyClass"
      : (value as EntityValue | undefined)?.typename;

  const nodeInterface: GraphQLInterfaceType = new GraphQLInterfaceType({
    name: "Node",
    // No resolvers: an interface's field resolvers never execute — graphql-js
    // dispatches on the runtime object type, whose own plan carries them. The
    // fields exist here so a selection through Query.node(id:) or
    // OntologyClass.instances (a NodeConnection) is legal.
    //
    // Exactly two members. Everything descriptive moved behind `_meta`, so the
    // interface is identity plus self-description and nothing else — the
    // forward reference to `tbox` is safe because the thunk runs after
    // construction (the same pattern findNamedType uses below).
    fields: () => ({
      [STRUCTURAL_URI]: { type: new GraphQLNonNull(GraphQLID) },
      [STRUCTURAL_META]: { type: new GraphQLNonNull(tbox.entityMeta) },
    }),
    resolveType: resolveTypename,
  });

  const pageInfo = new GraphQLObjectType({
    name: "PageInfo",
    fields: {
      hasNextPage: { type: new GraphQLNonNull(GraphQLBoolean) },
      hasPreviousPage: { type: new GraphQLNonNull(GraphQLBoolean) },
      startCursor: { type: GraphQLString },
      endCursor: { type: GraphQLString },
    },
  });

  // ── registries with lazy construction ──
  const objectTypes = new Map<string, GraphQLObjectType>();
  const interfaceTypes = new Map<string, GraphQLInterfaceType>();
  const unionTypes = new Map<string, GraphQLUnionType>();
  const connectionTypes = new Map<string, GraphQLObjectType>();

  const findNamedType = (name: string): GraphQLNullableOutputType | undefined =>
    objectTypes.get(name) ??
    interfaceTypes.get(name) ??
    unionTypes.get(name) ??
    (name === "Node" ? nodeInterface : undefined) ??
    (name === "EntityMeta" ? tbox.entityMeta : undefined) ??
    SCALARS[name];

  const getConnectionType = (base: string): GraphQLObjectType => {
    let connection = connectionTypes.get(`${base}Connection`);
    if (connection) {
      return connection;
    }
    const edge = new GraphQLObjectType({
      name: `${base}Edge`,
      fields: () => ({
        node: {
          type: new GraphQLNonNull(findNamedType(base) ?? GraphQLString),
          resolve: (parent: { node: EntityValue }) => parent.node,
        },
        cursor: { type: new GraphQLNonNull(GraphQLString) },
      }),
    });
    connection = new GraphQLObjectType({
      name: `${base}Connection`,
      fields: () => ({
        edges: {
          type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(edge))),
        },
        pageInfo: { type: new GraphQLNonNull(pageInfo) },
      }),
    });
    connectionTypes.set(`${base}Connection`, connection);
    return connection;
  };

  const buildOutputType = (ref: TypeRef): GraphQLOutputType => {
    const base: GraphQLNullableOutputType =
      ref.kind === "connection"
        ? getConnectionType(ref.base)
        : (findNamedType(ref.base) ?? GraphQLString);
    if (ref.kind !== "connection" && ref.list) {
      // List fields are always [T!]!: resolvers filter missing
      // items rather than nulling them, and an empty list is the default.
      return new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(base)));
    }
    return ref.nonNull ? new GraphQLNonNull(base) : base;
  };

  const buildArgs = (plan: FieldPlan): GraphQLFieldConfigArgumentMap => {
    const args: GraphQLFieldConfigArgumentMap = {};
    if (plan.connectionArgs) {
      Object.assign(args, CONNECTION_ARGS);
    }
    if (plan.langArgs) {
      Object.assign(args, LANG_ARGS);
    }
    for (const [name, spec] of Object.entries(plan.args ?? {})) {
      const scalar = SCALARS[spec.type] ?? GraphQLString;
      args[name] = {
        type: spec.required ? new GraphQLNonNull(scalar) : scalar,
      };
    }
    return args;
  };

  const buildFieldConfig = (
    plan: FieldPlan,
  ): GraphQLFieldConfig<EntityValue, CompilerContext> => ({
    type: buildOutputType(plan.type),
    args: buildArgs(plan),
    resolve: plan.resolve,
    description: plan.description,
  });

  const buildFieldsConfig = (
    fields: Map<string, FieldPlan>,
  ): GraphQLFieldConfigMap<EntityValue, CompilerContext> => {
    const config: GraphQLFieldConfigMap<EntityValue, CompilerContext> = {};
    for (const [name, plan] of fields) {
      config[name] = buildFieldConfig(plan);
    }
    return config;
  };

  // ── TBox (needs the Node interface and the NodeConnection factory) ──
  const tbox = buildTBoxSchema(
    plan.mapped,
    nodeInterface,
    () => getConnectionType("Node"),
    {
      pageInfo,
      explicit: options.mode === "explicit",
      report: options.validationReport,
    },
  );

  // ── generated interfaces ──
  for (const iface of plan.interfaces.values()) {
    interfaceTypes.set(
      iface.name,
      new GraphQLInterfaceType({
        name: iface.name,
        description: iface.description,
        interfaces: () =>
          iface.parents
            .map((p) => (p === "Node" ? nodeInterface : interfaceTypes.get(p)))
            .filter((i): i is GraphQLInterfaceType => i !== undefined),
        fields: () => buildFieldsConfig(iface.fields),
        resolveType: resolveTypename,
      }),
    );
  }

  // ── generated unions ──
  for (const union of plan.unions.values()) {
    unionTypes.set(
      union.name,
      new GraphQLUnionType({
        name: union.name,
        types: () =>
          union.members
            .map((m) => objectTypes.get(m))
            .filter((t): t is GraphQLObjectType => t !== undefined),
        resolveType: resolveTypename,
      }),
    );
  }

  // ── extensions (validated below, merged into type construction) ──
  const resolveExtensions = (
    input: SchemaExtensionsInput | undefined,
  ): Record<
    string,
    Record<string, GraphQLFieldConfig<EntityValue, CompilerContext>>
  > => {
    if (!input) {
      return {};
    }
    if (typeof input === "function") {
      return input({
        type: (name) => objectTypes.get(name),
        iface: (name) =>
          interfaceTypes.get(name) ??
          (name === "Node" ? nodeInterface : undefined),
      });
    }
    return input;
  };

  // Extension lookup is lazy (inside field thunks) so the factory form can
  // reference generated types that exist by the time fields are resolved.
  let extensionsCache:
    | Record<
        string,
        Record<string, GraphQLFieldConfig<EntityValue, CompilerContext>>
      >
    | undefined;
  const getExtensionFields = (
    typeName: string,
  ): Record<string, GraphQLFieldConfig<EntityValue, CompilerContext>> => {
    extensionsCache ??= resolveExtensions(options.extensions);
    return extensionsCache[typeName] ?? {};
  };

  // ── generated object types ──
  for (const type of plan.types.values()) {
    objectTypes.set(
      type.name,
      new GraphQLObjectType<EntityValue, CompilerContext>({
        name: type.name,
        description: type.description,
        interfaces: () =>
          type.interfaces
            .map((i) => (i === "Node" ? nodeInterface : interfaceTypes.get(i)))
            .filter((i): i is GraphQLInterfaceType => i !== undefined),
        fields: () => {
          const generated = buildFieldsConfig(type.fields);
          for (const [name, config] of Object.entries(
            getExtensionFields(type.name),
          )) {
            // Object.hasOwn, not a truthy lookup: see the Query builder below
            // — these field maps are plain objects and inherit
            // Object.prototype, so `generated.toString` answers with the
            // prototype method for a type that has no such field.
            if (Object.hasOwn(generated, name)) {
              diagnostics.push({
                severity: "error",
                code: "C002",
                message: `extension field ${type.name}.${name} conflicts with a generated field`,
                phase: PHASE,
              });
              continue;
            }
            generated[name] = {
              ...config,
              resolve: guard(config.resolve ?? defaultFieldResolver),
            };
          }
          return generated;
        },
      }),
    );
  }

  // C001 — extensions referencing unknown types (Query is always known).
  extensionsCache ??= resolveExtensions(options.extensions);
  const extensions = extensionsCache;
  for (const typeName of Object.keys(extensions)) {
    if (typeName !== "Query" && !plan.types.has(typeName)) {
      diagnostics.push({
        severity: "error",
        code: "C001",
        message: `extension references unknown type ${typeName}`,
        phase: PHASE,
      });
    }
  }

  // ── Query ──
  const queryType = new GraphQLObjectType<unknown, CompilerContext>({
    name: "Query",
    fields: () => {
      const fields: GraphQLFieldConfigMap<unknown, CompilerContext> = {
        ...tbox.queryFields,
      };
      for (const [name, fieldPlan] of plan.queryFields) {
        // The TBox root fields (ontologies/ontology/ontologyClass/
        // ontologyProperty) are part of the schema contract: a generated
        // root field landing on one of them gets the SAME C002 error+drop
        // treatment as a consumer extension would — the TBox field is kept,
        // never silently overwritten.
        //
        // The occupancy test must be OWN-property: `fields` is a plain
        // object and therefore inherits Object.prototype, so a truthy
        // `fields[name]` answers for `toString`, `valueOf`, `constructor`
        // and their siblings on a map that holds none of them. A class named
        // `ToString` mints the perfectly legal root field `Query.toString`,
        // which collides with no TBox field and must NOT be dropped — and a
        // fatal C002 naming a conflict the schema does not contain is worse
        // than the collision it was built to catch, because there is no
        // rename that clears it.
        if (Object.hasOwn(fields, name)) {
          diagnostics.push({
            severity: "error",
            code: "C002",
            message: `generated root field Query.${name} conflicts with a TBox root field, so the compile is refused. Rename the class (mappings: { "<iri>": { graphqlName: "…" } })`,
            phase: PHASE,
          });
          continue;
        }
        fields[name] = buildFieldConfig(fieldPlan) as GraphQLFieldConfig<
          unknown,
          CompilerContext
        >;
      }
      for (const [name, config] of Object.entries(
        getExtensionFields("Query"),
      )) {
        // Same map, same own-property rule as above.
        if (Object.hasOwn(fields, name)) {
          diagnostics.push({
            severity: "error",
            code: "C002",
            message: `extension field Query.${name} conflicts with a generated field`,
            phase: PHASE,
          });
          continue;
        }
        fields[name] = config as GraphQLFieldConfig<unknown, CompilerContext>;
      }
      return fields;
    },
  });

  // ── schema ──
  // Embeddable-only interfaces and their implementors may be unreachable
  // from Query; list every generated type explicitly so they are retained.
  const allTypes = [
    ...objectTypes.values(),
    ...interfaceTypes.values(),
    ...unionTypes.values(),
    tbox.entityMeta,
  ];

  const directives = options.incremental
    ? [...specifiedDirectives, GraphQLDeferDirective, GraphQLStreamDirective]
    : [...specifiedDirectives];

  let schema: GraphQLSchema | null = null;
  let sdl = "";
  let extensionDefinitions: ComposedSchema["extensionDefinitions"] =
    Object.freeze({});
  try {
    // GraphQLObjectType constructors validate names eagerly; field thunks
    // run during validateSchema — both belong under the C003 umbrella so a
    // bad name surfaces as a diagnostic, not a raw GraphQLError.
    schema = new GraphQLSchema({
      query: queryType,
      types: allTypes,
      directives,
      extensions: {
        keGraphql: {
          exposeReport: options.validationReport && options.mode !== "explicit",
        } satisfies GateMarker,
      },
    });
    if (Object.keys(extensions).length > 0) {
      // The types the schema has without its extensions: all that its own
      // types reach when the fields the extensions added are left out. The
      // types of graphql itself are among them whether or not a field uses
      // them. Under the try: a type that cannot be walked or printed
      // surfaces as a C003 diagnostic.
      const ownTypes = new Set<GraphQLNamedType>([
        ...specifiedScalarTypes,
        ...introspectionTypes,
      ]);
      const addedFields = new Map(
        Object.entries(extensions).map(([typeName, added]) => [
          typeName,
          new Set(Object.keys(added)),
        ]),
      );
      for (const type of [queryType, ...allTypes]) {
        collectNamedTypes(
          type,
          ownTypes,
          (holder, fieldName) =>
            (holder === queryType || objectTypes.get(holder.name) === holder) &&
            (addedFields.get(holder.name)?.has(fieldName) ?? false),
        );
      }
      extensionDefinitions = freezeDeep(
        printExtensionDefinitions(extensions, ownTypes),
      );
    }
    guardSchema(schema);
    if (!options.skipValidation) {
      const validationErrors = validateSchema(schema);
      for (const error of validationErrors) {
        diagnostics.push({
          severity: "error",
          code: "C003",
          message: error.message,
          phase: PHASE,
        });
      }
      if (validationErrors.length > 0) {
        schema = null;
      } else {
        sdl = buildProvenanceHeader(options) + printSchema(schema);
      }
    } else if (options.extensions) {
      // Skipping full validation (the artifact-boot fast path) must still honor
      // the fatal C001/C002 contract. validateSchema normally triggers the
      // field thunks where extension conflicts are detected; force them here so
      // a C002 conflict surfaces as a diagnostic instead of silently dropping
      // the extension field.
      for (const type of [queryType, ...objectTypes.values()]) {
        type.getFields();
      }
    }
  } catch (error) {
    // The only throw sites inside this try are graphql-js schema construction,
    // validateSchema, and printSchema; all throw Error instances, so the
    // non-Error else fallback below cannot be reached in practice.
    let message: string;
    /* v8 ignore else -- unreachable: every throw site inside this try (graphql-js type construction, validateSchema, printSchema) throws an Error instance, so no fixture can drive the String(error) arm; it stays because `catch` is typed `unknown` and dropping it would mean asserting a type the language does not guarantee */
    if (error instanceof Error) {
      message = error.message;
    } else {
      message = String(error);
    }
    diagnostics.push({
      severity: "error",
      code: "C003",
      message,
      phase: PHASE,
    });
    schema = null;
  }

  return { output: { schema, sdl, extensionDefinitions }, diagnostics };
}
