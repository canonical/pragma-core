# install-playwright

Installs the browsers a browser test suite launches, through that suite's own Playwright, and verifies the exact revisions it expects.

## Inputs

| Input | Required | Meaning |
|---|---|---|
| `install` | yes | `true` installs; any other value skips and says so in the log. |
| `package` | yes | The workspace package, relative to the repository root, whose own `playwright` dependency resolves the install. |
| `browsers` | yes | The browsers to install and verify, separated by spaces, such as `chromium firefox webkit`. |

## Outputs

None.

## What it changes

- Runs `playwright install --with-deps <browsers>` through `<package>/node_modules/playwright`, which installs system packages with apt.
- Writes the browsers to `~/.cache/ms-playwright`, and fails naming each revision that `<package>`'s `playwright-core` expects and did not install. Chromium includes its headless shell.

## What it never does

- Use `bunx playwright`, which can fetch a different Playwright from the registry.
- Decide whether browsers are needed: the caller passes `install`.
- Run the browser suites.

## Requires

- `setup-env` first, so `node_modules` is installed.

## Use

```yaml
- uses: canonical/pragma-core/ci/actions/install-playwright@<full sha> # <core tag>
  with:
    install: "true"
    package: packages/svelte/ds-global
    browsers: chromium firefox webkit
```
