import type {
  IncrementalResults,
  InitialIncrementalResult,
  SubsequentIncrementalResult,
} from "../lib/execution/index.js";

/** An incremental result with exactly the payloads given, in graphql v17's shape. */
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
  };
}
