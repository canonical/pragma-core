import {
  adaptToRelayPayloads,
  type CompilerContext,
  executeLocal,
} from "@canonical/ke-graphql";
import type { GraphQLSchema } from "graphql";
import {
  type FetchFunction,
  type GraphQLResponse,
  Observable,
} from "relay-runtime";

/**
 * The fetch function of a Relay network that executes each operation in this
 * process, against a compiled schema. `createContext` is called once for each
 * operation and returns its context, as `result.createContext(store)` does.
 */
export default function createFetch(
  schema: GraphQLSchema,
  createContext: () => CompilerContext,
): FetchFunction {
  return (request, variables) =>
    Observable.create<GraphQLResponse>((sink) => {
      const controller = new AbortController();
      const run = async (): Promise<void> => {
        const result = await executeLocal({
          schema,
          source: request.text ?? "",
          variableValues: variables,
          contextValue: createContext(),
          abortSignal: controller.signal,
        });
        for await (const payload of adaptToRelayPayloads(result)) {
          // A payload already translated is still yielded after an abort.
          if (controller.signal.aborted) {
            return;
          }
          // Relay's response type does not accept a payload as it is typed
          // here: this cast is the application's statement that it does.
          sink.next(payload as GraphQLResponse);
        }
        sink.complete();
      };
      run().catch((error: Error) => {
        // An aborted execution rejects with one of several errors: test the
        // signal, not the error class.
        if (!controller.signal.aborted) {
          sink.error(error);
        }
      });
      // Relay calls this when it unsubscribes from the request.
      return () => controller.abort();
    });
}
