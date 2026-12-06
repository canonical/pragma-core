# Your own packages

A package is a folder of definitions, data and skills that extends a graph. `add` brings one into a project from a path, a git repository or npm; there is no registry of our own. Every package a project loads is pinned in one committed lock file, so two machines with the same lock build the same graph.

The examples say `prism`; a distribution built on prism (`pragma`) has the same commands under its own name, with its own lock, configuration and cache.

## Extend a graph with your own data

1. Start a package inside the project:

   ```bash
   prism init packages/my-terms
   ```

   This writes `packages/my-terms/prism.json` and the empty folders `definitions/`, `data/` and `skills/`.

2. Put your ontology (classes, properties) as Turtle in `definitions/`, your instance data as Turtle in `data/`, and any skills as `skills/<skill>/SKILL.md`.

3. Add it, and query:

   ```bash
   prism add ./packages/my-terms
   prism graph query "SELECT ?s WHERE { ?s a <https://example.org/terms#Thing> }"
   ```

`add` pins the folder by a hash of its content and rebuilds. When you change the files, run `prism update my-terms` to pin the new content; until then, builds refuse the changed folder.

These commands are for people: `add`, `remove`, `update` and `init` are not MCP tools, so an agent cannot fetch a package on a prompt.

The project needs a configuration file (`prism.config.ts`, at its smallest `export default {};`): the lock lives beside it, and the project root is the folder that holds it, so commands run from any subfolder use the same store. A path package, or a `file://` git repository, must lie inside the project; the lock records either relative to its own folder (a repository as `file:<path>`), so it names the same package on every machine that checks the project out.

## Skills

A package's skills are seen only where the package is: a project's in that project (`prism skill list` there), the global set's outside any project. `add`, `update`, `remove` and `sources update` write no skill outside the project and the cache: each scope's skills are copied, from exactly the files the lock pins, into one folder of the cache, which `skill` reads.

To hand them to an agent, run `prism setup skills` (`--local` for the project's harness folders, `--global` for yours) on the command line; over MCP, `setup` links only the distribution's own skills. Each link names its skill and the package it comes from, a link made by anything else is never replaced, and `remove` deletes the links it made for the package's skills. The links point into this machine's cache, so they are per-machine: keep the harness skill folders they land in (`.agents/skills/`, `.claude/skills/`) out of version control. A package's skill is named by lowercase ASCII letters, digits and hyphens, and its folder and its SKILL.md `name` must be the same. A package's skill may not take the name of a skill the distribution ships or another package brings.

## Commands

| Command | What it does |
|---|---|
| `add <source>` | Pins a package and rebuilds. `<source>` is a folder path, a git URL, or `npm:<name>[@<version or range>]`. Git takes `--tag`, `--branch` or `--rev` (a full commit), and `--subpath` for a package inside a repository; with none, it follows the default branch. |
| `remove <name>` | Drops a package and rebuilds. Refuses while another package depends on it. |
| `update <name>`, `update --all` | Moves one pin, or every pin, to what its source gives now (a branch's tip, a tag, the newest version in a range, a folder's content). The only command that moves a pin; without a name it moves nothing unless `--all` is passed, and lists what it would move. |
| `init [dir] [--name]` | Starts a package: `prism.json` and its three folders. |
| `sources update` | Builds from the lock and moves nothing. Run it after a pull brings a new lock, or when a command says the lock changed. |

`add`, `remove` and `update` take `--global` to change the packages used outside any project. Global packages never load inside a project, and a project's never load outside it.

How a source is read is fixed by its spelling: `npm:` is npm, anything with `://` is git (`https://`, `ssh://`, `file://`, optionally written `git+https://`), and everything else is a path.

## `prism.json`

```json
{
  "name": "my-terms",
  "version": "0.1.0",
  "definitions": "definitions",
  "data": "data",
  "skills": "skills",
  "dependencies": { "base-terms": "^1.0.0" }
}
```

Only `name` and `version` are required; `init` writes all six so they are in view. An npm package's `name` and `version` must match what npm publishes. The three folders default to their own names and must stay inside the package. A name is lowercase letters, digits, `.`, `_` and `-`, optionally under one `@scope/`. Any other key is an error. Ranges are `1.2.0`, `^1.2.0`, `~1.2.0`, `>=1.2.0` or `*`; a pre-release satisfies only a range that names it exactly.

Dependencies are checked, never fetched: each must be another package the project has added, at a version its range accepts, and they may not form a cycle. Add a dependency before what depends on it.

## The lock

The lock, `prism.lock` beside the configuration (`<name>.lock` for a distribution built on prism, so two distributions in one folder keep apart), is JSON with `lockfileVersion: 1`. `packages` holds each added package by name: its version, its source, its dependencies, its pin — `commit` for git, `tarball` and `integrity` (sha512) for npm — and, for every kind, the `contentHash` of its files, which each build checks, so a cached checkout or tarball edited by hand is refused. `configPacks` pins the packs the configuration declares: a git pack to its commit, every pack by the hash of what it contributed.

A path's content hash is SHA-256 over one line per file — the manifest and every file under the three folders, in path order — each line being the path, a NUL, the file's SHA-256 and a newline. Entries whose name starts with `.` are skipped.

A cached copy that no longer has its pinned content is discarded and fetched again once before a build fails. A store is read only when it was built from exactly the lock on disk. After a lock changes, reads stop and say so until `sources update` rebuilds.

## Safety

A package brings definitions, data and skills only: nothing in it is run or imported. Commands and generators cannot come from a package.

- Git never checks a working tree out. The revision is fetched into a bare object store (with a blob size filter where the server supports one), listed with `ls-tree`, and the package's files are read as blobs and written by prism, so no `core.autocrlf`, `.gitattributes` rule (line endings, working-tree encoding) or filter can change a byte: the content hash is the same on every machine. Git runs as the system `git`, with a fixed argument list and no shell, bound to its own object store and with an environment built from an allowlist: no `GIT_*` variable of the caller reaches it, so a run from inside a hook cannot touch your repository. Your own git configuration is still read, for credential helpers and proxies. A URL or ref that begins with `-` is refused; only the `file`, `https` and `ssh` transports are allowed; hooks, submodules and large-file downloads are off. Every object fetched is checked (`fetch.fsckObjects`), and a tree path with an empty, `.`, `..` or `.git` segment, a backslash or a control character is refused, never normalised. SHA-1 and SHA-256 repositories are both read. The tree is listed with sizes before any blob is read, and links, submodules and sizes over the limits refuse it; a `--subpath` is a plain folder path (no glob characters, `.`/`..` or empty segments) matched as text. The settings that would start a program (`core.hooksPath`, `core.fsmonitor`, `uploadpack.packObjectsHook`, `core.alternateRefsCommand`, `core.gitProxy`, `protocol.ext.allow`, submodule recursion) are overridden on every call. When no one can answer a prompt, git and ssh do not ask for credentials. A URL carrying a credential is refused, since the lock would record it.
- npm packages are not installed. The tarball is downloaded from the registry's own origin (`<NAME>_NPM_REGISTRY`, default `https://registry.npmjs.org`; HTTPS, or plain HTTP on the loopback interface only), checked against its sha512 integrity, and unpacked by prism itself: no lifecycle script runs, links and `..` paths are refused, nothing unpacked is executable.
- A package holds plain files: a symbolic link, or a folder leading outside the package, is refused. Sizes are bounded: 32 MiB per file, 256 MiB and 20,000 files per package.
- Offline, every pin already in the cache builds; a pin that is not fails, naming what to fetch.

## Where files live

Each base folder is found by one lookup order, first match wins:

1. `<NAME>_CONFIG_DIR`, `<NAME>_DATA_DIR`, `<NAME>_STATE_DIR`, `<NAME>_CACHE_DIR` (`PRISM_CACHE_DIR`), used as the folder itself;
2. `$XDG_CONFIG_HOME/<name>`, `$XDG_DATA_HOME/<name>`, `$XDG_STATE_HOME/<name>`, `$XDG_CACHE_HOME/<name>`;
3. `~/.config/<name>`, `~/.local/share/<name>`, `~/.local/state/<name>`, `~/.cache/<name>`.

Relative or empty values are ignored. The global configuration is `config.json` in the config folder; the global lock is in the data folder beside the installed skills; packs, git checkouts and npm tarballs are in the cache folder. `prism doctor` prints every path it used, and which step chose each base folder.
