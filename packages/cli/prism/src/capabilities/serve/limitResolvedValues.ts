/**
 * Count the values a request resolves, and stop it past a limit.
 *
 * Depth, page size and the number of fields in the query text bound what a
 * query asks for, not what it gets: lists the schema does not page (a
 * class's subclasses, superclasses, properties) multiply under one another,
 * so a few hundred bytes can ask for millions of values. Every field's
 * resolver is wrapped, once, to count against the request's own budget,
 * kept beside its execution context. Past the limit the request is
 * exhausted: every resolver it still reaches throws at once, before doing
 * any work, so execution unwinds without expanding another list, and the
 * caller answers with one error instead of the partial result.
 */

import {
  defaultFieldResolver,
  GraphQLError,
  type GraphQLFieldResolver,
  type GraphQLSchema,
  isObjectType,
} from "graphql";

/** One request's budget. */
interface Budget {
  remaining: number;
}

/** The counting seam a schema gets: a budget per execution context. */
export interface ResolvedValueLimit {
  /** Give a request's context its budget. */
  readonly track: (context: object) => void;
  /** Whether the request that owns `context` passed its budget. */
  readonly exceeded: (context: object) => boolean;
}

/**
 * Wrap every field resolver of `schema` to count against its request's
 * budget. Mutates the schema's fields: call it once, on a schema this
 * thread owns.
 *
 * @param schema - The executable schema.
 * @param max - The most values one request may resolve.
 * @returns The seam that gives each request's context its budget.
 */
export function limitResolvedValues(
  schema: GraphQLSchema,
  max: number,
): ResolvedValueLimit {
  const budgets = new WeakMap<object, Budget>();
  const exhausted = new GraphQLError(
    `The query resolves more than ${max} values; ask for fewer.`,
  );
  for (const type of Object.values(schema.getTypeMap())) {
    if (!isObjectType(type) || type.name.startsWith("__")) continue;
    for (const field of Object.values(type.getFields())) {
      const resolve: GraphQLFieldResolver<unknown, unknown> =
        field.resolve ?? defaultFieldResolver;
      field.resolve = (source, args, context, info) => {
        const budget =
          typeof context === "object" && context !== null
            ? budgets.get(context)
            : undefined;
        if (budget !== undefined) {
          budget.remaining -= 1;
          if (budget.remaining < 0) throw exhausted;
        }
        return resolve(source, args, context, info);
      };
    }
  }
  return {
    track: (context) => {
      budgets.set(context, { remaining: max });
    },
    exceeded: (context) => (budgets.get(context)?.remaining ?? 0) < 0,
  };
}
