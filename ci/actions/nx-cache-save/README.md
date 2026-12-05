# nx-cache-save

Saves the Nx cache that `setup-env` restored, after dropping the entries no job has used for too long.

## Inputs

| Input | Required | Meaning |
|---|---|---|
| `key` | yes | The key to save under: `setup-env`'s `nx-cache-key` output. |
| `max-age-days` | yes | Entries no job has served or stored for more than this many days are dropped before saving. |

## Outputs

None.

## What it changes

- Deletes the tars in `/tmp/nx-remote-cache` whose file time is older than `max-age-days`. `setup-env`'s cache server touches every entry it serves, and a restore keeps file times, so the time is the entry's last use.
- Saves `/tmp/nx-remote-cache` under `key` with `actions/cache/save`.

## What it never does

- Decide whether to save: the caller runs it only where a save should happen, and skips it when `setup-env` reports an exact hit (`nx-cache-hit`).
- Restore anything.

## Requires

- `setup-env` earlier in the same job.

## Use

```yaml
- name: Setup environment
  id: setup
  uses: canonical/pragma-core/ci/actions/setup-env@<full sha> # <core tag>
  with:
    node-version: "24"
    build-command: bunx lerna run build:all
# … the job's checks and tests …
- name: Save the Nx cache
  if: ${{ steps.setup.outputs.nx-cache-hit != 'true' }}
  uses: canonical/pragma-core/ci/actions/nx-cache-save@<full sha> # <core tag>
  with:
    key: ${{ steps.setup.outputs.nx-cache-key }}
    max-age-days: 7
```
