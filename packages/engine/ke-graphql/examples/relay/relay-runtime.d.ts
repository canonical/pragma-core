// The names of `relay-runtime` that `createFetch.ts` uses, declared here so
// that this repository type-checks the example without installing Relay. An
// application gets them from `relay-runtime` and its types, and never needs
// this file. The declarations leave out members of the published types that the
// example does not use. The members of a response are as optional and as mutable
// as the published ones, so the example needs the same cast as an application.
declare module "relay-runtime" {
  export interface Variables {
    [name: string]: unknown;
  }

  export interface RequestParameters {
    readonly name: string;
    readonly text: string | null;
  }

  export interface PayloadError {
    message: string;
    locations?: Array<{ line: number; column: number }> | undefined;
    path?: Array<string | number>;
  }

  export interface GraphQLResponseWithData {
    data: { [key: string]: unknown };
    errors?: PayloadError[] | undefined;
    extensions?: { [key: string]: unknown } | undefined;
    label?: string | undefined;
    path?: Array<string | number> | undefined;
  }

  export interface GraphQLResponseWithoutData {
    data?: { [key: string]: unknown } | undefined;
    errors: PayloadError[];
    extensions?: { [key: string]: unknown } | undefined;
    label?: string | undefined;
    path?: Array<string | number> | undefined;
  }

  export interface GraphQLResponseWithExtensionsOnly {
    data: null;
    extensions: { [key: string]: unknown };
  }

  export type GraphQLSingularResponse =
    | GraphQLResponseWithData
    | GraphQLResponseWithExtensionsOnly
    | GraphQLResponseWithoutData;

  export type GraphQLResponse =
    GraphQLSingularResponse | readonly GraphQLSingularResponse[];

  export interface Sink<T> {
    next(value: T): void;
    error(error: Error): void;
    complete(): void;
    readonly closed: boolean;
  }

  export interface Subscribable<T> {
    subscribe(observer: Sink<T>): { unsubscribe(): void };
  }

  export class Observable<T> implements Subscribable<T> {
    private constructor(source: never);
    static create<V>(
      source: (sink: Sink<V>) => undefined | (() => unknown),
    ): Observable<V>;
    subscribe(observer: Sink<T>): { unsubscribe(): void };
  }

  export type FetchFunction = (
    request: RequestParameters,
    variables: Variables,
  ) =>
    | Subscribable<GraphQLResponse>
    | Promise<GraphQLResponse>
    | GraphQLResponse;
}
