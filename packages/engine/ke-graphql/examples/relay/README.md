# ke-graphql behind Relay, without a server

`createFetch.ts` is the fetch function an application writes to run Relay
operations in the same process as the store: a page that holds its graph, a
server render, a test. Nothing in `@canonical/ke-graphql` depends on Relay;
the function is application code, and this copy is the documented example.

```ts
import { Environment, Network, RecordSource, Store } from "relay-runtime";
import createFetch from "./createFetch.js";

const { schema, createContext } = await compile(store, { incremental: true });
const environment = new Environment({
  network: Network.create(createFetch(schema, () => createContext(store))),
  store: new Store(new RecordSource()),
});
```

What it relies on:

- `executeLocal` and `adaptToRelayPayloads` each take the signal Relay's
  unsubscription aborts: the first cancels the execution, the second stops
  yielding. Neither learns it from the other. An aborted execution rejects
  with one of several errors, among them the adapter's own for a stream that
  ended before its last payload, so the function tests `signal.aborted`, not
  the error class, before it reports an error. An unsubscribed request ends
  with no error and no completion.
- `adaptToRelayPayloads` yields one payload for a plain operation and several
  for a deferred one, as plain data, and none after the signal aborts. The
  payload of a deferred fragment holds every field delivered so far at the
  fragment's path, so Relay finds each field it asks for; it repeats what an
  earlier payload held.
- The objects in a payload's `data` have no prototype, as graphql builds
  them. As observed, relay-runtime 21.0.1 accepts them and relay-runtime
  18.2.0 failed on them with `hasOwnProperty is not a function`; no other
  version was tried. An application whose Relay fails so copies each payload
  here, before `sink.next`, for example with `structuredClone`.
- Relay gives a persisted operation an id and no text. The function reports
  such an operation as an error; an application that persists its operations
  resolves the text first.
- Relay's `GraphQLResponse` type does not accept a payload without a cast.
  The cast is the application's.

`relay-runtime.d.ts` declares the few names of `relay-runtime` the example
uses, so that this package type-checks the example without installing Relay.
An application installs `relay-runtime` and its types and does not need that
file. The example is type-checked and linted with the package and ships
nowhere: it is outside the build and the npm tarball.
