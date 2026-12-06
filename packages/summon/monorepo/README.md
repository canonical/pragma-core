# @canonical/summon-monorepo

Monorepo generator for [Summon](https://www.npmjs.com/package/@canonical/summon) — scaffolds a new Bun + Lerna monorepo with CI, release, and shared configuration.

## Overview

This generator creates a complete monorepo shell with opinionated defaults aligned to Canonical's engineering standards. It does **not** create an initial package — use [`@canonical/summon-package`](https://www.npmjs.com/package/@canonical/summon-package) to add packages after setup.

## Usage

```bash
# Interactive mode
bunx summon monorepo

# With arguments
summon monorepo --name=my-project --description="My awesome project"
```

## What's Generated

```
<repo>/
├── .github/
│   ├── workflows/            # Explicit workflows on pragma-core's shared CI actions
│   │   ├── verify.pull-request.yml     # Pull request checks (affected build, checks, tests)
│   │   ├── verify.main.yml             # Main branch checks
│   │   ├── lint-title.pull-request.yml # Pull request title and type label
│   │   └── tag.yml                     # Release (version, tag, publish, GitHub Release)
│   └── PULL_REQUEST_TEMPLATE.md
├── packages/                  # Empty (use summon-package to add packages)
├── scripts/
│   ├── check-workspace-ranges.ts # Workspace sibling range guard, run by CI and the release
│   └── publish-status.ts      # Compare local vs. npm registry versions
├── .bun-version               # The pinned Bun, read by CI
├── .gitignore
├── biome.json                 # Extends @canonical/biome-config
├── lerna.json                 # Fixed versioning
├── LICENSE
├── nx.json                    # Nx caching + target defaults
├── package.json               # Lerna scripts, metadata
├── README.md
├── renovate.json              # Extends the shared pragma-core preset
└── tsconfig.json              # Extends chosen TypeScript config
```

## Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `name` | string | `my-monorepo` | Monorepo name (kebab-case), used as-is |
| `description` | string | `""` | Description |
| `license` | `LGPL-3.0` \| `GPL-3.0` | `LGPL-3.0` | Root license |
| `typescriptConfig` | string | `@canonical/typescript-config` | Shared TypeScript config |
| `repository` | string | `""` | GitHub repository URL |
| `bunVersion` | string | `1.3.9` | Bun version written to `.bun-version` |
| `initGit` | boolean | `true` | Initialize git repository |
| `runInstall` | boolean | `true` | Run `bun install` after creation |

## Opinionated Defaults

| Decision | Value |
|----------|-------|
| Package manager | Bun (pinned, lockfile committed) |
| Module system | ESM (`"type": "module"`) |
| Build output | `dist/esm/` + `dist/types/` |
| Test runner | Vitest with v8 coverage |
| Test file pattern | `*.test.ts` |
| Linter/formatter | Biome via `@canonical/biome-config` |
| Versioning | Lerna fixed mode |
| Orchestration | Lerna + Nx caching |
| CI | Explicit workflows whose shared steps are pragma-core's CI actions, pinned by commit |
| PR lint | Conventional commits with a workspace package scope, type label derived from the title |
| Merge strategy | Squash merge with PR title |
| Release | `tag.yml` workflow_dispatch, atomic version push, npm OIDC trusted publishing, GitHub Release |
| Dependencies | Renovate, extending the shared pragma-core preset |

## Continuous Integration

The generated repository receives no copy of the CI machinery. Its four workflows are written out in full, so reading them tells what the repository checks and ships, and every shared step is one of [pragma-core's CI actions](https://github.com/canonical/pragma-core/tree/main/ci):

```yaml
- name: Set up the environment
  uses: canonical/pragma-core/ci/actions/setup-env@<full sha> # <core tag>
  with:
    node-version: "24"
    build-command: bunx lerna run build:all
```

Every input of a shared action is written in the workflow; none has a default. Every workflow starts from `permissions: {}` and each job names the access it needs, and only the release push keeps its checkout credentials. All actions are pinned by commit with the tag beside it, from one place in this generator, `src/shared/ciActions.ts`. In a generated repository, Renovate's shared preset groups the pragma-core pins into one pull request per core release.

## Post-Setup Actions

After running the generator:

1. **Configure npm trusted publishers** for each package (repo + `tag.yml`) after its first manual publish
2. **Configure squash merge** as the default (or only) merge strategy
3. **Set "Default commit message"** to "Pull request title"
4. **Require the "Pull request checks pass" check** on `main`
5. **Create a `release` environment** limited to `main`, holding a `DEPLOY_KEY` secret: a deploy key with write access, which pushes the release commit and tag
6. **Generate initial changelogs** (optional): `bun run lerna version --conventional-commits --no-git-tag-version --no-push --yes`
7. **Initial publish** (optional): Run the `tag.yml` workflow from GitHub Actions
8. **Add packages** using `summon-package`

## Development

```bash
# Run checks
bun run check

# Run tests
bun run test
```

## License

GPL-3.0
