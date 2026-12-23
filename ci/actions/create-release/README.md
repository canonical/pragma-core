# create-release

Creates the GitHub Release for a tag, with notes generated from its commits, and attaches the files the caller lists.

## Inputs

| Input | Required | Meaning |
|---|---|---|
| `version` | yes | The released version, without tag prefix. |
| `tag-prefix` | yes | Prefix of the release tag, such as `v`. |
| `files` | yes | The files to attach, separated by spaces or new lines, relative to the repository root. An empty value attaches nothing. Each listed file must exist and be non-empty. |

## Outputs

None.

## What it changes

- Creates the GitHub Release for `<tag-prefix><version>` with generated notes, attaching `files`. When the release exists, uploads `files` to it, so a re-run is safe.

## What it never does

- Build a file to attach: the caller builds it in a step of its own before this one.
- Create the tag: it must already be on `origin`.

## Requires

- `GH_TOKEN` in the step environment, with `contents: write`.

## Use

```yaml
- uses: canonical/pragma-core/ci/actions/create-release@<full sha> # <core tag>
  env:
    GH_TOKEN: ${{ github.token }}
  with:
    version: ${{ env.VERSION }}
    tag-prefix: v
    files: ""
```
