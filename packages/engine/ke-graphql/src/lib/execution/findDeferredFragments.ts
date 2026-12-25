// =============================================================================
// The deferred fragments of an operation, found in the data they are on.
//
// graphql announces no deferred fragment whose every field an earlier payload
// already held, and says nothing of it. It decides so when the fragment around
// it is delivered (for an outermost one, with the initial result or with the
// streamed item it is on): from then on a fragment is announced, or it never
// will be. So the fragments are found level by level, each time those written
// directly inside what was just delivered.
//
// The selections are read as graphql's own executor reads them, which exports
// no function for it: the same conditions, and the same parent for a fragment
// that is reached in two ways.
// =============================================================================

import {
  type FieldNode,
  type FragmentDefinitionNode,
  type FragmentSpreadNode,
  type GraphQLCompositeType,
  GraphQLDeferDirective,
  GraphQLIncludeDirective,
  type GraphQLObjectType,
  GraphQLSkipDirective,
  GraphQLStreamDirective,
  getDirectiveValues,
  getNamedType,
  type InlineFragmentNode,
  isAbstractType,
  isObjectType,
  type SelectionNode,
  type SelectionSetNode,
  typeFromAST,
  type ValidatedExecutionArgs,
  type validateExecutionArgs,
} from "graphql";
import type { DeferredFragment, ResultPath } from "./types.js";

/**
 * The deferred fragments of one operation. The object keeps state: each search
 * that reaches a list with `@stream` remembers, by the path of the list, what
 * the operation selects on its later items. Those items arrive one by one, long
 * after the search that found their list, and `findInItem` has only the path
 * to know them by.
 */
interface DeferredFragments {
  /**
   * The outermost ones, given the data of the initial result. Called first: it
   * remembers the streamed lists of that data, as `findInner` of a fragment
   * and `findInItem` do for the lists they reach.
   */
  findInResult(data: unknown): DeferredFragment[];
  /**
   * The outermost ones of an item that was streamed into the list at `path`;
   * none when no earlier search reached that list.
   */
  findInItem(
    path: ResultPath,
    index: number,
    item: unknown,
  ): DeferredFragment[];
}

const getResponseKey = ({ alias, name }: FieldNode): string =>
  (alias ?? name).value;

/** One `@defer` of the document, and the one it is directly inside, if any. */
interface DeferUsage {
  label: string | undefined;
  selection: FragmentSpreadNode | InlineFragmentNode;
  within: DeferUsage | undefined;
}

/** A selection set, and the innermost `@defer` it is in, if any. */
interface Scope {
  selectionSet: SelectionSetNode;
  within: DeferUsage | undefined;
}

/** What the operation selects on one object: its fields that hold objects, and its `@defer`s. */
interface Selected {
  fields: Map<string, FieldSelection>;
  usages: DeferUsage[];
}

/** What the operation selects on the objects of one field. */
interface FieldSelection {
  type: GraphQLCompositeType;
  scopes: Scope[];
  /** The response keys that hold the name of the object's type, and nothing else. */
  typenameKeys: ReadonlySet<string>;
  /** Kept for each type the objects have, so a list is read once, not per item. */
  selectedByType: Map<GraphQLCompositeType, Selected>;
  /** With `@stream`: how many items the list comes with, and the later ones. */
  stream?: { initialCount: number; item: FieldSelection };
}

const readDefinition = (
  { fragmentDefinitions }: ValidatedExecutionArgs,
  selection: FragmentSpreadNode | InlineFragmentNode,
): FragmentDefinitionNode | InlineFragmentNode | undefined =>
  selection.kind === "InlineFragment"
    ? selection
    : fragmentDefinitions[selection.name.value];

const isLeftOut = (
  { variableValues }: ValidatedExecutionArgs,
  selection: SelectionNode,
): boolean =>
  getDirectiveValues(GraphQLSkipDirective, selection, variableValues)?.if ===
    true ||
  getDirectiveValues(GraphQLIncludeDirective, selection, variableValues)?.if ===
    false;

const appliesTo = (
  { schema }: ValidatedExecutionArgs,
  { typeCondition }: FragmentDefinitionNode | InlineFragmentNode,
  type: GraphQLCompositeType,
): boolean => {
  const condition = typeCondition && typeFromAST(schema, typeCondition);
  return (
    condition === undefined ||
    condition === type ||
    (isAbstractType(condition) &&
      schema.isSubType(condition, type as GraphQLObjectType))
  );
};

const findTypenameKeys = (
  operation: ValidatedExecutionArgs,
  scopes: ReadonlyArray<Scope>,
): Set<string> => {
  const keys = new Set<string>();
  // Objects of different types can have different fields under one key. Such
  // a key says nothing before the type is known.
  const otherKeys = new Set<string>();
  const read = new Set<unknown>();
  const visit = ({ selections }: SelectionSetNode): void => {
    for (const selection of selections) {
      if (selection.kind === "Field") {
        const isTypename = selection.name.value === "__typename";
        (isTypename ? keys : otherKeys).add(getResponseKey(selection));
        continue;
      }
      const definition = readDefinition(operation, selection);
      if (definition && !read.has(definition)) {
        read.add(definition);
        visit(definition.selectionSet);
      }
    }
  };
  for (const { selectionSet } of scopes) {
    visit(selectionSet);
  }
  return new Set([...keys].filter((key) => !otherKeys.has(key)));
};

const createSelection = (
  operation: ValidatedExecutionArgs,
  type: GraphQLCompositeType,
  scopes: Scope[],
): FieldSelection => ({
  type,
  scopes,
  typenameKeys: isAbstractType(type)
    ? findTypenameKeys(operation, scopes)
    : new Set(),
  selectedByType: new Map(),
});

const readUsage = (
  { variableValues }: ValidatedExecutionArgs,
  selection: DeferUsage["selection"],
  within: DeferUsage | undefined,
): DeferUsage | undefined => {
  const defer = getDirectiveValues(
    GraphQLDeferDirective,
    selection,
    variableValues,
  );
  return defer?.if === true
    ? {
        label: typeof defer.label === "string" ? defer.label : undefined,
        selection,
        within,
      }
    : undefined;
};

/** What `collect` reads for an object: its fields that hold objects, by key, and its `@defer`s. */
interface Collected {
  /** Of several nodes for one key, graphql reads the first one's `@stream`. */
  grouped: Map<string, { first: FieldNode; scopes: Scope[] }>;
  usages: DeferUsage[];
}

/** Reads the selections as graphql's `collectFields` does. */
const collect = (
  operation: ValidatedExecutionArgs,
  scopes: ReadonlyArray<Scope>,
  type: GraphQLCompositeType,
): Collected => {
  const grouped: Collected["grouped"] = new Map();
  const usages: DeferUsage[] = [];
  // Under which `@defer` each named fragment was read. As in graphql, one
  // read outside any is not read again: its fields are delivered already.
  const read = new Map<string, Set<DeferUsage["selection"] | undefined>>();

  const visit = ({ selectionSet, within }: Scope): void => {
    for (const selection of selectionSet.selections) {
      if (isLeftOut(operation, selection)) {
        continue;
      }
      if (selection.kind === "Field") {
        if (selection.selectionSet) {
          const key = getResponseKey(selection);
          const group = grouped.get(key) ?? { first: selection, scopes: [] };
          group.scopes.push({ selectionSet: selection.selectionSet, within });
          grouped.set(key, group);
        }
        continue;
      }
      const definition = readDefinition(operation, selection);
      if (!definition || !appliesTo(operation, definition, type)) {
        continue;
      }
      const usage = readUsage(operation, selection, within);
      const innermost = usage ?? within;
      if (selection.kind === "FragmentSpread") {
        const name = selection.name.value;
        const under = read.get(name) ?? new Set();
        if (under.has(undefined) || under.has(innermost?.selection)) {
          continue;
        }
        read.set(name, under.add(innermost?.selection));
      }
      if (usage) {
        usages.push(usage);
      }
      visit({ selectionSet: definition.selectionSet, within: innermost });
    }
  };
  scopes.forEach(visit);
  return { grouped, usages };
};

/** What the operation selects on an object of `type`, for the search in its value. */
const select = (
  operation: ValidatedExecutionArgs,
  scopes: ReadonlyArray<Scope>,
  type: GraphQLCompositeType,
): Selected => {
  const { schema, variableValues } = operation;
  const { grouped, usages } = collect(operation, scopes, type);
  const fields = new Map<string, FieldSelection>();
  for (const [key, { first, scopes: fieldScopes }] of grouped) {
    const fieldType = getNamedType(
      schema.getField(type, first.name.value)?.type,
    ) as GraphQLCompositeType;
    const field = createSelection(operation, fieldType, fieldScopes);
    const stream = getDirectiveValues(
      GraphQLStreamDirective,
      first,
      variableValues,
    );
    if (stream?.if === true) {
      // An item that is streamed comes whole: graphql forgets what `@defer`
      // the list itself was in.
      const item = createSelection(
        operation,
        fieldType,
        fieldScopes.map((scope) => ({ ...scope, within: undefined })),
      );
      field.stream = { initialCount: stream.initialCount as number, item };
    }
    fields.set(key, field);
  }
  return { fields, usages };
};

const readType = (
  { schema }: ValidatedExecutionArgs,
  object: Record<string, unknown>,
  { type, typenameKeys }: FieldSelection,
): GraphQLCompositeType => {
  for (const key of typenameKeys) {
    const named = schema.getType(String(object[key]));
    if (isObjectType(named)) {
      return named;
    }
  }
  return type;
};

/**
 * Reads the deferred fragments of a validated operation; none is found when its
 * arguments were not valid, or when it declares fragment variables, an
 * experiment of graphql's parser.
 *
 * A type condition is evaluated on the type the schema gives a field and, for
 * an interface or a union, on the `__typename` the operation asks for there,
 * under any alias that is not also the key of another field on that object.
 * Without one, a fragment on a narrower type is not found.
 *
 * The object returned remembers the streamed lists its searches reach, so the
 * data is searched in the order it is delivered.
 */
export default function findDeferredFragments(
  operation: ReturnType<typeof validateExecutionArgs>,
): DeferredFragments {
  if (
    !("operation" in operation) ||
    Object.values(operation.fragments).some(
      ({ variableSignatures }) => variableSignatures,
    )
  ) {
    return { findInResult: () => [], findInItem: () => [] };
  }

  /** The later items of each streamed list that was delivered, by its path. */
  const streamedByPath = new Map<string, FieldSelection>();

  /** The fragments directly inside `outer` in `value`: those of an object, then those below it. */
  const search = (
    value: unknown,
    selection: FieldSelection,
    path: ResultPath,
    outer: DeferUsage | undefined,
  ): DeferredFragment[] => {
    if (Array.isArray(value)) {
      return value.flatMap((item, index) =>
        search(item, selection, [...path, index], outer),
      );
    }
    if (typeof value !== "object" || value === null) {
      return [];
    }
    const object = value as Record<string, unknown>;
    const type = readType(operation, object, selection);
    const selected =
      selection.selectedByType.get(type) ??
      select(operation, selection.scopes, type);
    selection.selectedByType.set(type, selected);

    const found = selected.usages
      .filter(({ within }) => within === outer)
      .map(
        (usage): DeferredFragment => ({
          path,
          ...(usage.label === undefined ? {} : { label: usage.label }),
          findInner: (inner) => search(inner, selection, path, usage),
        }),
      );
    for (const [key, field] of selected.fields) {
      if (!field.scopes.some(({ within }) => within === outer)) {
        continue;
      }
      const at = [...path, key];
      let member = object[key];
      if (field.stream && Array.isArray(member)) {
        streamedByPath.set(JSON.stringify(at), field.stream.item);
        member = member.slice(0, field.stream.initialCount);
      }
      found.push(...search(member, field, at, outer));
    }
    return found;
  };

  const { selectionSet, operation: kind } = operation.operation;
  const root = createSelection(
    operation,
    operation.schema.getRootType(kind) as GraphQLObjectType,
    [{ selectionSet, within: undefined }],
  );
  return {
    findInResult: (data) => search(data, root, [], undefined),
    findInItem: (path, index, item) => {
      const streamed = streamedByPath.get(JSON.stringify(path));
      return streamed
        ? search(item, streamed, [...path, index], undefined)
        : [];
    },
  };
}
