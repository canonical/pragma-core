// =============================================================================
// The deferred fragments around a deferred fragment, read from the operation.
//
// graphql announces no fragment that adds nothing of its own, not even one that
// holds a deferred fragment which does: it announces the inner one alone. Relay
// looks for the inner one only once it has read the outer one, so the outer
// one must be named here, from the document.
// =============================================================================

import {
  type FieldNode,
  type FragmentSpreadNode,
  GraphQLDeferDirective,
  GraphQLIncludeDirective,
  GraphQLSkipDirective,
  getDirectiveValues,
  type InlineFragmentNode,
  type SelectionSetNode,
  type validateExecutionArgs,
} from "graphql";
import type { PendingEntry } from "./types.js";

/** One deferred fragment of the operation, at one place of the result. */
interface DeferredFragment {
  label: string | undefined;
  path: PendingEntry["path"];
  /** The deferred fragments this one is written directly inside. */
  within: Set<DeferredFragment>;
}

/** A selection set, and the innermost deferred fragment it is in, if any. */
interface Scope {
  selectionSet: SelectionSetNode;
  within: DeferredFragment | undefined;
}

const collectOuter = (
  { within }: DeferredFragment,
  found: Set<DeferredFragment>,
): void => {
  for (const outer of within) {
    if (!found.has(outer)) {
      collectOuter(outer, found);
      found.add(outer);
    }
  }
};

/**
 * The label and the path of each deferred fragment that `pending` is written
 * inside, the outer ones first; none when the arguments were not valid.
 *
 * `@skip`, `@include` and the condition of `@defer` are honoured. Type
 * conditions are not evaluated, so a fragment on a type the object does not
 * have can be among them.
 */
export default function findEnclosingFragments(
  operation: ReturnType<typeof validateExecutionArgs>,
  { label, path }: Pick<PendingEntry, "label" | "path">,
): Array<{ label?: string; path: PendingEntry["path"] }> {
  if (!("operation" in operation)) {
    return [];
  }
  const { fragmentDefinitions, variableValues } = operation;

  const isLeftOut = (
    selection: FieldNode | FragmentSpreadNode | InlineFragmentNode,
  ): boolean =>
    getDirectiveValues(GraphQLSkipDirective, selection, variableValues)?.if ===
      true ||
    getDirectiveValues(GraphQLIncludeDirective, selection, variableValues)
      ?.if === false;

  /** Reads the selections of one object: its fields and its deferred fragments. */
  const readObject = (scopes: Scope[], at: PendingEntry["path"]) => {
    const fields: Array<{ field: FieldNode; within: Scope["within"] }> = [];
    const deferred = new Map<object, DeferredFragment>();
    // A named fragment is read once under each deferred fragment, however many
    // spreads reach it: without this, fragments that each spread the next one
    // twice would double the work at every step.
    const read = new Map<string, Set<Scope["within"]>>();

    const visit = ({ selectionSet, within }: Scope): void => {
      for (const selection of selectionSet.selections) {
        if (isLeftOut(selection)) {
          continue;
        }
        if (selection.kind === "Field") {
          fields.push({ field: selection, within });
          continue;
        }
        const defer = getDirectiveValues(
          GraphQLDeferDirective,
          selection,
          variableValues,
        );
        let innermost = within;
        if (defer?.if === true) {
          innermost = deferred.get(selection) ?? {
            label: typeof defer.label === "string" ? defer.label : undefined,
            path: at,
            within: new Set(),
          };
          deferred.set(selection, innermost);
          if (within) {
            innermost.within.add(within);
          }
        }
        if (selection.kind === "InlineFragment") {
          visit({ selectionSet: selection.selectionSet, within: innermost });
          continue;
        }
        const name = selection.name.value;
        const under = read.get(name) ?? new Set();
        const definition = fragmentDefinitions[name];
        if (definition && !under.has(innermost)) {
          read.set(name, under.add(innermost));
          visit({ selectionSet: definition.selectionSet, within: innermost });
        }
      }
    };
    scopes.forEach(visit);
    return { fields, deferred };
  };

  let scopes: Scope[] = [
    { selectionSet: operation.operation.selectionSet, within: undefined },
  ];
  for (const [depth, key] of path.entries()) {
    if (typeof key === "number") {
      continue;
    }
    const { fields } = readObject(scopes, path.slice(0, depth));
    scopes = fields.flatMap(({ field, within }) =>
      (field.alias ?? field.name).value === key && field.selectionSet
        ? [{ selectionSet: field.selectionSet, within }]
        : [],
    );
  }

  const found = new Set<DeferredFragment>();
  for (const fragment of readObject(scopes, path).deferred.values()) {
    if (fragment.label === label) {
      collectOuter(fragment, found);
    }
  }
  return [...found].map((outer) => ({
    path: outer.path,
    ...(outer.label === undefined ? {} : { label: outer.label }),
  }));
}
