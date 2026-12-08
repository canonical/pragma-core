# Shared CI actions

The composite actions pragma-core offers to other repositories. Core's own workflows use them from the same commit, as `./ci/actions/<name>`; core-only actions stay in `.github/actions/`.

| Action | Does |
|---|---|
| [`setup-env`](actions/setup-env/README.md) | Installs Node and Bun, restores caches, installs dependencies, starts the Nx cache server and builds. |
| [`save-nx-cache`](actions/save-nx-cache/README.md) | Drops the Nx cache entries unused for too long and saves the rest under setup-env's key. |
| [`prune-caches`](actions/prune-caches/README.md) | Deletes the Actions caches of closed pull requests and the caches superseded on their ref. |
| [`install-browsers`](actions/install-browsers/README.md) | Installs and verifies the Playwright browsers a suite launches. |
| [`setup-git`](actions/setup-git/README.md) | Sets the committer identity. |
| [`bump-versions`](actions/bump-versions/README.md) | Bumps, regenerates, commits, tags and pushes a release atomically, retrying when `main` moves. |
| [`publish-packages`](actions/publish-packages/README.md) | Publishes the packages the registry does not have yet. |
| [`create-release`](actions/create-release/README.md) | Creates the GitHub Release for a tag and attaches the listed files. |
| [`apply-type-label`](actions/apply-type-label/README.md) | Reconciles a pull request's type labels against its title. |
| [`compute-title-scopes`](actions/compute-title-scopes/README.md) | Lists the scopes a pull request title may carry. |

## Pinning

Another repository pins the full commit SHA and writes the core release tag of that commit beside it:

```yaml
- uses: canonical/pragma-core/ci/actions/setup-env@<full sha> # <core tag>
  with:
    node-version: "24"
    build-command: bunx lerna run build:all
```

Nothing is published to a registry: GitHub resolves any folder of this public repository at any commit. Renovate's shared preset, `configs/renovate/default.json`, groups the bumps of these pins into one pull request when core tags a release. An urgent fix is pinned by hand to its merge commit.

## Contract

Each action's README states its inputs, outputs, what it changes and what it never does. Every input is required and written in the caller; an action never reads a file of the calling repository by path, and its scripts are reached through `$GITHUB_ACTION_PATH`. Adding, removing or renaming an input is an API change, and so is renaming an action: its folder is its public id, named verb first for what it achieves, never for the tool it runs. The `ci` code standards in `packages/semantics/code-standards` state these rules.

## Lint

This folder is the private workspace package `@canonical/ci`. Its `check` runs `scripts/check-ci.sh` over `ci/` and `.github/`: actionlint, shellcheck and zizmor, all blocking; zizmor's rules are in `.github/zizmor.yml`, and a finding kept on purpose carries a `# zizmor: ignore[<rule>]` comment saying why. The three are release binaries pinned by version and SHA-256. A change under either folder makes the package affected, so `nx affected -t check` runs it in pull requests; `bun run check:ci` runs it alone.
