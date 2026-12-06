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

## Serving a graph and checking a project

The example package `packages/semantics/catalogue-example` (a product catalogue in a subset of Schema.org) is what these two commands are shown on. A project names it in its `prism.config.ts`:

```ts
export default {
  packs: [{ name: "catalogue-example", source: "file://../catalogue-example" }],
};
```

### `prism check`

Checks the project, for its gate, and exits 1 when anything fails:

1. **configuration**: the configuration loads and every package it names is found; a package's `prism.json` is read when it has one.
2. **packages**: every Turtle file parses (a failure names the package, the file and the line), and the files under `data/` use only classes and properties some package defines, or the standard vocabularies (RDF, RDFS, OWL, XSD, SHACL, SKOS, Dublin Core terms, the engine's `graphql:` rule terms).
3. **contract**: the packages are built into a store the way `sources update` builds one, and the schema it serves satisfies the contract of `@canonical/prism-contract`: `satisfiesContract` on its SDL, then every contract field, slots included, asked of one thing in each class that has any.
4. **shapes**: where the packages declare SHACL shapes, the validation report, counted by severity. A violation fails; a warning is reported and does not. A result names the thing and the property: the store does not record which file a statement came from.

A later check is skipped when an earlier one leaves nothing to check. It needs no `sources update` first. Exit codes: 0 every check passed, 1 a check failed, 2 misuse, 3 the store is unavailable. `prism doctor` checks the machine and the installation; `prism check` checks the project.

### `prism serve`

Serves the project's store over GraphQL at `/graphql`, for a site to read, until Ctrl-C or SIGTERM:

```
$ prism sources update
$ prism serve
graph ready at http://127.0.0.1:5175/graphql
```

| Flag | Default | What it does |
|---|---|---|
| `--hostname` | `127.0.0.1` | The address to listen on, exactly; `0.0.0.0` listens on every interface. |
| `--port` | `5175` | The port; `0` picks a free one and the ready line names it. |
| `--cors <origin>` | none | An origin whose pages may read the answers, matched exactly; repeat for more. There is no wildcard. |

It is one process that prints one line when it listens and nothing per request, so a site's `dev` script can start it beside its bundler as a named process. It answers queries only: mutations and subscriptions are refused. Introspection is on. It loads nothing from the network, so there is no query explorer. Limits: a request body of 1 MiB, a query of 50,000 characters, a nesting depth of 20, connection pages of at most 100, 2,000 fields per operation, and 10 seconds per request (a slower query is answered with an error; it is not cancelled). Internal errors are answered as `Internal server error`, with no message, stack or path. On a loopback address it answers only requests addressed to `localhost`, `127.0.0.1` or `[::1]`. A store that has not been built exits 3 with the `sources update` recovery.

## Development

```bash
bun run build   # emit dist/
bun run check   # biome, tsc, webarchitect
bun run test    # vitest with coverage
```
