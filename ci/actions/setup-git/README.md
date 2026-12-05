# setup-git

Sets the identity Git records on the commits and tags the job makes.

## Inputs

| Input | Required | Meaning |
|---|---|---|
| `name` | yes | The committer name, such as `${{ github.actor }}`. |
| `email` | yes | The committer email. |

## Outputs

None.

## What it changes

- Sets `user.name` and `user.email` in the runner's global Git configuration.

## What it never does

- Configure credentials, a deploy key or a remote: the caller's `actions/checkout` does, with its `ssh-key`.

## Use

```yaml
- uses: canonical/pragma-core/ci/actions/setup-git@<full sha> # <core tag>
  with:
    name: ${{ github.actor }}
    email: webteam@canonical.com
```
