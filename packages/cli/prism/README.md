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

## Development

```bash
bun run build   # emit dist/
bun run check   # biome, tsc, webarchitect
bun run test    # vitest with coverage
```
