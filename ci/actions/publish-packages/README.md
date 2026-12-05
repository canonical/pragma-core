# publish-packages

Publishes every public package whose manifest version the registry does not have yet.

## Inputs

| Input | Required | Meaning |
|---|---|---|
| `version` | yes | The released version, without tag prefix. |

## Outputs

None.

## What it changes

- Runs `lerna publish from-package` to npm. A pre-release goes to the dist-tag named after its identifier (`0.30.0-experimental.1` to `experimental`); a stable release to `latest`.

## What it never does

- Run outside `refs/heads/main`: it exits with an error.
- Authenticate: the caller's job grants `id-token: write` for npm trusted publishing and sets up the registry with `actions/setup-node`.
- Bump, tag or retry against the registry. A partial publish is recovered by running it again.

## Use

```yaml
- uses: canonical/pragma-core/ci/actions/publish-packages@<full sha> # <core tag>
  with:
    version: ${{ env.VERSION }}
```
