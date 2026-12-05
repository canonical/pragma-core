# apply-type-label

Reconciles a pull request's managed type labels against its title.

## Inputs

| Input | Required | Meaning |
|---|---|---|
| `github-token` | yes | The token that reads the pull request and writes its labels; `${{ github.token }}` is enough. |

## Outputs

None.

## What it changes

- Adds the type label the title implies (`feat`, `fix`, `docs`, `refactor`, `chore`, `test`, `ci`, `revert`) and `breaking` for a `!`, and removes the managed labels the title no longer implies. Creates a missing managed label.

## What it never does

- Touch a label outside the managed set.
- Label a pull request from a fork.
- Validate the title: the caller's title lint does, with the same type list.

## Requires

- A `pull_request` event and a job with `pull-requests: write` and `issues: write`.

## Use

```yaml
- uses: canonical/pragma-core/ci/actions/apply-type-label@<full sha> # <core tag>
  with:
    github-token: ${{ github.token }}
```
