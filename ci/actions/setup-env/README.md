# setup-env

Prepares a checked-out Bun and Lerna monorepo for a job: Node, Bun, caches, install, Nx cache server, build.

## Inputs

| Input | Required | Meaning |
|---|---|---|
| `node-version` | yes | The Node version to install, such as `24`. |
| `build-command` | yes | The command that builds the packages, run in bash from the repository root. |

## Outputs

None.

## What it changes

- Installs Node (`actions/setup-node`) and the Bun version named in the caller's `.bun-version`.
- Restores and saves three caches: `node_modules`, Bun's global cache, and the Nx cache in `/tmp/nx-remote-cache`. Keys carry the runner OS release.
- Sets `OS_VERSION`, `NX_SELF_HOSTED_REMOTE_CACHE_SERVER` and `NX_SELF_HOSTED_REMOTE_CACHE_ACCESS_TOKEN` in the job environment.
- Runs `bun install --ignore-scripts` twice and fails if `bun.lock` changed.
- Starts a local Nx cache server on port 9876 for the rest of the job.
- Runs `build-command`.

## What it never does

- Check out the repository: the caller runs `actions/checkout` first.
- Install Playwright browsers: see `install-playwright`.
- Run a lifecycle script during install, or read a file of the caller other than `.bun-version`, `bun.lock` and the manifests Bun reads.

## Use

```yaml
- uses: canonical/pragma-core/ci/actions/setup-env@<full sha> # <core tag>
  with:
    node-version: "24"
    build-command: bunx lerna run build:all
```
