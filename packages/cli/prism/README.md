# @canonical/prism-cli

`prism` is a command line and an MCP server over a knowledge graph. One grammar projects both: every command a person types is a tool an agent calls. Bare `prism` has no domain of its own: no packs, no nouns, no snapshot, no skills. A project gives it a graph through its own `prism.config.ts` and `prism sources update`.

A **distribution** is prism run with data of its own: its name, help, packs, the nouns those packs declare, the domain terms its graph is read with, an optional embedded snapshot of the graph, bundled skills, and the editor extension `setup lsp` installs. `@canonical/pragma-cli` is one distribution. It holds data and a single entry file:

```ts
#!/usr/bin/env node
import { run } from "@canonical/prism-cli/run";
import { distribution } from "../pragma.conf.js";

await run(distribution);
```

`run(distribution)` installs the data before the program loads, so everything the command line says about itself follows from it: the binary and MCP server name, the config, cache and skills paths (`$XDG_CONFIG_HOME/<name>`, `$XDG_CACHE_HOME/<name>`, `.<name>/skills`), the environment variables it reads (`<NAME>_NO_AUTO_LLM`), the scheme of the resources it serves (`<name>:{+uri}`), what `--version` prints and what `upgrade` installs.

Projects add their own packages of definitions, data and skills with `add`, pinned in a committed lock: see [docs/packages.md](docs/packages.md).

## Package surface

| Import | What it is |
|---|---|
| `@canonical/prism-cli` | Types only: `Distribution`, `DistributionConfig` and the shapes they are built from, plus the command grammar's types. |
| `@canonical/prism-cli/run` | `run(distribution)`, the one runtime entry a distribution calls. |
| `prism` (bin) | The bare command line, run as `prism.conf.ts`. |

## The `Distribution`

| Field | Required | What it carries |
|---|---|---|
| `config` | yes | `name`, `help`, `issuesUrl`, `packs` (with their read stories), `prefixes`, and optionally `logo`, `colophon`, `orientation` (what an agent is told about the graph), `verbs` (wording for the program's own verbs) and `editorExtension`. It is also the lowest config layer. |
| `configFile` | yes | The file `config` is authored in, quoted in diagnostics. |
| `package` | yes | `name`, `version`, `engines.node` and `url` (a module inside the distribution's package, from which its install is found). |
| `vocabulary` | no | The terms for alternative names and prompts. Absent: no alternative names, no prompts. |
| `skillsDir` | no | The skills the package ships. |
| `embedded` | no | The graph snapshot that answers a fresh install offline: manifest and stories as strings, the index and the graph as loaders. Absent: reads need a built pack. |
| `checks` | no | Checks added under `check`: each a name, its wording, the paths it takes and where its checker is, as a module and an export (see below). Absent: `check` runs only its own four. |

## Serving a graph and checking a project

The example package `packages/semantics/catalogue-example` (a product catalogue in a subset of Schema.org) is what these two commands are shown on. A project names it in its `prism.config.ts`:

```ts
export default {
  packs: [{ name: "catalogue-example", source: "file://../catalogue-example" }],
};
```

### `prism check`

Checks the project, for its gate, and exits 1 when anything fails:

1. **configuration**: the configuration loads and every package is found, read exactly as a build reads it. With a `prism.lock`, packages resolve at the versions it pins (an edit the lock does not know fails, naming the `update` that fixes it) and an added package is read through its `prism.json` folders; without one, the packs the configuration declares are read from `definitions/` and `data/`, so a declared pack whose manifest names other folders fails. Manifests are read with the package commands' parser; a package with none is a warning.
2. **packages**: every Turtle file parses (a failure names the package, the file and the line). Every term written in a standard vocabulary (RDF, RDFS, OWL, XSD, SHACL, SKOS, Dublin Core terms, the engine's `graphql:` rule terms) must be one that vocabulary defines, so `rdfs:lable` fails. Every class and property the data uses must be defined in some package's definitions folder; data cannot define its own terms. A term finding names the file and the first line that writes the term.
3. **contract**: the packages are built into a store the way `sources update` builds one, and the schema it serves satisfies the contract of `@canonical/prism-contract`: `satisfiesContract` on its SDL, every contract field asked once from the query root, then every contract field reachable from each of up to five things per class, and from their class, slots included. A concrete class with no things, of its own, below it, or given to a blank node in the data, is a warning. A graph whose data folders give no thing a class fails the packages check. A pack built only for the check is removed afterwards.
4. **shapes**: where the packages declare SHACL shapes, the validation report, counted by severity. A violation fails; a warning is reported and does not (the verdict is "violation-free", never SHACL's `conforms`, which any warning makes false). A result names the thing and the property: the store does not record which file a statement came from. A shape the engine cannot compile is reported here.

A later check is skipped when an earlier one leaves nothing to check. It needs no `sources update` first. On the five design-system packages, with the cache warm and no package fetched, it takes 7 to 12 s and about 0.7 GB, depending on the machine's load. Exit codes: 0 every check passed, 1 a check failed, 2 misuse, 3 the store is unavailable. With `--format json` the envelope's `ok` says the command ran and `data.passed` says whether the project passed. It is not an MCP tool. `prism doctor` checks the machine and the installation; `prism check` checks the project.

#### Checks a distribution adds

A distribution can add checks of its own to `check`, each declared on its `Distribution` as data:

```ts
checks: [{
  name: "spelling",
  summary: "Check the spelling of the notes.",
  useWhen: "after writing or editing a note",
  paths: { name: "path", doc: "A note, or a folder of them", endings: [".md"] },
  example: { path: ["notes/a.md", "notes/b.md"] },
  checker: { module: "@acme/spelling", export: "check" },
  maxFileBytes: 262_144, // optional, only ever lower than the kernel's bound
  deadline: 10_000, // optional, only ever lower than the kernel's default
}]
```

That one declaration gives `<bin> check spelling <path...>`, its help page and reference entry, and the `check_spelling` MCP tool, which is read-only. The report and the exit code are `check`'s own: 1 when a finding is a failure, 2 when a named path is refused. Names are lowercase words joined by hyphens, short enough for a 64-character tool name; a declaration that breaks a rule is a configuration error when the program loads.

**The checker** is named as a module and an export, resolved as an import written in the distribution's own file would be: a package the distribution's `package.json` lists in `dependencies`, or a `./` path beside that file. It is loaded only when the check runs, in a worker thread with a 256 MB heap, no environment and no output, and is handed one file at a time, `{ file, text }`; it returns findings (severity, message, and optionally rule, line and column), and anything else it returns fails the check. At the deadline, 30 s unless the declaration lowers it, the worker is terminated, whatever it is doing, and the check fails: a checker that blocks or allocates without end holds neither the command line nor the MCP server, and each run starts its own worker. A checker that throws is answered with a fixed message, never its own.

**The kernel reads the files.** The workspace is the working directory (over MCP, the server's), and a check refuses to run when that is the filesystem root or the user's home folder itself. A named path must stay inside the workspace (a link included), exist, and be a folder or a regular file with one of the declared `endings`; anything else is refused before the checker loads. A folder stands for every regular file beneath it with one of the endings; a named folder holding none is a failure, so a mistyped folder does not pass. Links are never followed at any level, hidden folders and `node_modules` are not entered, and a folder that cannot be read is one finding while the rest is still checked. A folder is listed only while its real path is the path it was reached by, and each file is opened without following a link and without blocking, then verified on the open descriptor (a regular file, its real path inside the workspace) before it is read; so a file or folder swapped for a link is refused, and nothing reached through a link is named in a finding. Where the system cannot name an open descriptor's file (there is no `/proc`, as on macOS), the path is resolved again and must be the same file as the descriptor, which narrows the window rather than closing it. A hard link to a file outside the workspace cannot be told apart from the file itself, and is read. Findings name each file under the path it was named by.

**Bounds**, the same for every declared check: a file over 1 MiB (or the declaration's lower `maxFileBytes`) is reported and not read; reading stops after 1,000 files, 16 MiB, or 10,000 folder entries, and below 32 folders; findings are kept up to 100 as they arrive and the rest counted, and a message is cut at 1,000 characters.

Only the distribution declares checks: a project or global config that sets `checks` is a configuration error, and a package's `prism.json` cannot name one, so nothing outside the distribution's own dependencies runs. The bare `prism` declares none.

### `prism serve`

Serves the project's pack over GraphQL at `/graphql`, for a site to read, until Ctrl-C or SIGTERM:

```
$ prism sources update
$ prism serve
graph ready at http://127.0.0.1:5175/graphql
```

| Flag | Default | What it does |
|---|---|---|
| `--hostname` | `127.0.0.1` | The address to listen on, exactly; `0.0.0.0` or `::` listens on every interface, with a warning on stderr. |
| `--port` | `5175` | The port; `0` picks a free one and the ready line names it. |
| `--cors <origin>` | none | An origin whose pages may read the answers, matched exactly; repeat for more. There is no wildcard. |
| `--allow-host <name>` | none | A host name clients use to reach the server beyond `localhost`, `127.0.0.1`, `[::1]` and the address listened on; repeat for more. |

It is one process that prints one line when it listens and nothing per request, so a site's `dev` script can start it beside its bundler as a named process. When `sources update` points the project at a rebuilt store, it serves the new one and says so on stderr.

What it accepts:

- Queries only, as a POST with `content-type: application/json` and a body `{ "query": "…", "variables": {…}, "operationName": "…" }`. A GET, or a POST of another content type, is refused: those are the requests a page on another site can make a browser send without a preflight. Mutations and subscriptions are refused.
- Requests addressed to one of its host names only (421 otherwise), so a page whose own name resolves to this machine cannot read the graph.
- Preflights, private-network ones included, are answered for the `--cors` origins only.

Its limits, each answered with one error:

| Limit | Value |
|---|---|
| Request body | 1 MiB |
| Query text | 50,000 characters |
| Nesting depth | 20 |
| Fields per operation, fragments expanded | 2,000 |
| Connection page | 100 |
| Values resolved per request | 250,000 |
| Answer | 16 MiB |
| Time per request, from its first byte | 10 s |
| Heap per worker thread | 1 GiB |
| Request body rate | the body must be complete within 2 s of its headers, or keep arriving at 256 bytes a second or more; slower is answered 408 |
| Open connections | 64; at the cap the connection idle longest (idle, or still sending its request) is closed; headers within 5 s, checked every second; idle keep-alive 5 s |

Queries run in two worker threads, each with its own copy of the store. A worker past the deadline or out of memory is stopped, its request answered with an error, and a fresh one started after a backoff (250 ms, doubling to 8 s, where it stays while restarts keep coming, with one line a minute on stderr); it never exits on its own. A request with less than 250 ms of its time left when it reaches the pool is answered 503 at once and never reaches a worker, so a client that sends its body slowly cannot cause a restart. A query past the value budget or the answer size is refused by its worker, which keeps serving. The listening thread never runs a query, so it keeps answering. Requests go to the workers that can open the store; if none can, they are answered "The store cannot be opened." and the reason goes to stderr.

Memory: each worker holds its own copy of the store, so memory grows with the store and the number of workers. The heap limit bounds each worker's JavaScript heap; the store's own memory (WebAssembly) is not counted against it. Measured on one machine (load average around 30): Pragma's snapshot at rest 450 MB for the whole process and 880 MB at peak under a loop of two concurrent queries of about 1.6 MB answer each; the example catalogue 170 MB at rest and 225 MB under load. A worker opens Pragma's snapshot in about 2.4 s.

The validation report is not served: the workers' stores do not validate themselves, so a fresh worker repeats no validation, and the schema leaves out `Query.validation` and `EntityMeta.violations` rather than answering them empty. `prism check` gives the report. Internal errors are answered as `Internal server error`, with no message, stack or path. Introspection is on; there is no query explorer (the engine's loads its scripts from a CDN). A store that has not been built exits 3 with the `sources update` recovery.

## Development

```bash
bun run build   # emit dist/
bun run check   # biome, tsc, webarchitect
bun run test    # vitest with coverage
```
