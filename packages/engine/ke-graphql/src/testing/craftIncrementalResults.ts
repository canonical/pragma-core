import { buildSchema, parse } from "graphql";
import type {
  IncrementalResults,
  InitialIncrementalResult,
  SubsequentIncrementalResult,
} from "../lib/execution/index.js";

// An operation with no deferred fragment: the payloads written by hand then
// stand for every fragment there is.
const operation = {
  schema: buildSchema("type Query { crafted: Boolean }"),
  document: parse("{ crafted }"),
};

/**
 * An incremental result with exactly the payloads given, in graphql v17's
 * shape, for an operation in which nothing is deferred.
 */
export default function craftIncrementalResults(
  initialResult: InitialIncrementalResult,
  ...payloads: SubsequentIncrementalResult[]
): IncrementalResults {
  return {
    initialResult,
    subsequentResults: (async function* () {
      for (const payload of payloads) {
        yield payload;
      }
    })(),
    operation,
  };
}
