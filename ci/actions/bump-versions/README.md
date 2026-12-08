# bump-versions

Bumps package versions and changelogs, regenerates the caller's release data, commits, tags and pushes the release atomically, and re-bumps on the new `main` when `main` moves during the run.

## Inputs

| Input | Required | Meaning |
|---|---|---|
| `release-type` | yes | `stable`, or a pre-release identifier such as `experimental`. |
| `tag-prefix` | yes | Prefix of the release tag, such as `v`. |
| `force-publish` | yes | `true` bumps every package; `false` bumps the changed ones. |
| `regenerate-command` | yes | The caller's command that regenerates its release data, run in bash from the repository root on every attempt, with the new version in `RELEASE_VERSION`. |
| `attempts` | yes | How many times to bump and push before giving up when `main` keeps moving, such as `3`. |

## Outputs

| Output | Meaning |
|---|---|
| `version` | The released version, without prefix, set only once its commit and tag are on `origin`. |

## What it changes

- Runs `lerna version` with conventional commits. Before 1.0.0 a `BREAKING CHANGE:` footer bumps the minor, for a pre-release too (`0.49.0` → `0.50.0-experimental.0`, not `1.0.0-experimental.0`); the changelog still lists it under breaking changes. A `!` without the footer is not read. Outside CI, a pre-release that needs this and starts from a tree with local changes stops instead of touching them.
- Then runs `bun install`, then the caller's `check:ranges --fix`, `check:fix`, `regenerate-command` and `check:ranges` package scripts.
- Commits every change as `chore(monorepo): bumps the versions to <tag>`, creates an annotated tag and pushes both in one atomic push to `origin main`.
- On a rejected push when `main` moved: resets to the new `main` and starts again, up to `attempts` times.

## What it never does

- Set a committer identity: the caller runs `setup-git` first.
- Publish to npm or create a GitHub Release: see `publish-packages` and `create-release`.
- Read a file of the caller by path: what differs between repositories is `regenerate-command`.

## Requires

- A checkout with full history (`fetch-depth: 0`) and push access to `main`, such as a deploy key.
- Root package scripts `check:ranges` and `check:fix`.

## Use

```yaml
- uses: canonical/pragma-core/ci/actions/bump-versions@<full sha> # <core tag>
  with:
    release-type: ${{ inputs.release_type }}
    tag-prefix: v
    force-publish: ${{ inputs.force_publish }}
    regenerate-command: bun run --cwd packages/cli/pragma bundle
    attempts: "3"
```
