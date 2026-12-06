# compute-title-scopes

Lists the scopes a pull request title may carry, read from the workspace packages in the checked-out tree.

## Inputs

None.

## Outputs

| Output | Meaning |
|---|---|
| `scopes` | The allowed scopes, one per line, for `amannn/action-semantic-pull-request`'s `scopes` input. |

## What it changes

Nothing: it reads the root `package.json` `workspaces` and each matched package's `name`, drops the `@canonical/` prefix and appends `deps`, `monorepo`, `constitution` and `ci`.

## What it never does

- Install a toolchain: it needs only `bash` and `jq`.
- Commit the list: it is read from the tree on every run.

## Use

```yaml
- id: scopes
  uses: canonical/pragma-core/ci/actions/compute-title-scopes@<full sha> # <core tag>
- uses: amannn/action-semantic-pull-request@<full sha> # v6.1.4
  with:
    scopes: ${{ steps.scopes.outputs.scopes }}
```
