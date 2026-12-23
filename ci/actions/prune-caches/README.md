# prune-caches

Deletes the Actions caches nothing will restore again, so a repository's cache stays under GitHub's 10 GB limit.

## Inputs

| Input | Required | Meaning |
|---|---|---|
| `dry-run` | yes | `true` prints what would be deleted and deletes nothing; `false` deletes. |

## Outputs

None.

## What it changes

- Deletes every cache of a pull request that is no longer open: a cache is scoped to its ref, so only that pull request could restore it.
- On every other ref, deletes every cache superseded by a newer one of the same family, a family being the key without its last segment (the lockfile hash or the commit).
- Prints each deletion, and the usage before and after.

## What it never does

- Delete the newest cache of a family on a ref that is still in use.
- Run on its own: the caller's workflow decides when (on a closed pull request, on a schedule).

## Requires

- `GH_TOKEN` in the step environment, with `actions: write` (read is enough for a dry run) and `pull-requests: read`.

## Use

```yaml
- uses: canonical/pragma-core/ci/actions/prune-caches@<full sha> # <core tag>
  env:
    GH_TOKEN: ${{ github.token }}
  with:
    dry-run: "false"
```
