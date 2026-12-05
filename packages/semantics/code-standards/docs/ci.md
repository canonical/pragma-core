# CI Standards

Standards for ci development.

## Inputs are required, not defaulted

**Identifier:** `cs:ci.action.explicit_inputs`

No input of a shared action has a default that changes behaviour. A difference is a required input, written in the caller, so the caller's workflow shows every choice.

### Do

Require the input and write its value in the caller.
```yaml
# action.yml
inputs:
  attempts:
    required: true
# caller
- uses: ./ci/actions/bump-versions
  with:
    attempts: "3"
```

### Don't

Hide the choice in a default.
```yaml
inputs:
  attempts:
    required: false
    default: "3"
```

---

## Shared actions read no caller files

**Identifier:** `cs:ci.action.no_caller_files`

A shared action never reads a file of the calling repository by path, and reaches its own scripts through `$GITHUB_ACTION_PATH`. What differs between callers is a required input.

### Do

Take what differs as an input and run the action's own script.
```yaml
inputs:
  regenerate-command:
    required: true
runs:
  using: composite
  steps:
    - shell: bash
      run: '"$GITHUB_ACTION_PATH/bump.sh"'
```

### Don't

Look for a file in the caller's checkout.
```bash
if [ -f "$GITHUB_WORKSPACE/.github/regenerate.sh" ]; then
  "$GITHUB_WORKSPACE/.github/regenerate.sh"
fi
```

---

## Actions are named for their intent

**Identifier:** `cs:ci.naming.action`

An action folder is kebab-case, verb first, and names what the action achieves, never the tool it runs. The folder is the action's public id.

### Do

Name the outcome.
```yaml
- uses: ./ci/actions/bump-versions
- uses: ./ci/actions/publish-packages
```

### Don't

Name the tool, or put the noun first.
```yaml
- uses: ./ci/actions/lerna-version
- uses: ./ci/actions/npm-publish
```

---

## Display names state the intent

**Identifier:** `cs:ci.naming.display`

Every `name:` of a workflow, job, step and action is sentence case and states the intent, not the tool doing it, without abbreviations: a workflow a noun phrase, a job what it guarantees, an action or step an imperative.

### Do

Write the intent in sentence case.
```yaml
name: Pull request checks
jobs:
  test:
    name: Unit tests (Node 24)
```

### Don't

Name the tool or abbreviate.
```yaml
name: PR Lint
jobs:
  test:
    name: Vitest
```

---

## Workflow files are named purpose then trigger

**Identifier:** `cs:ci.naming.workflow`

A workflow file is `<purpose>.<trigger>.yml`. A purpose with several triggers is one thin file per trigger calling a local `_<purpose>.yml` that holds the jobs. `tag.yml` keeps its name.

### Do

One trigger per file, the jobs in the shared file.
```yaml
# check-links.weekly.yml
on:
  schedule:
    - cron: "0 6 * * 1"
jobs:
  check-links:
    uses: ./.github/workflows/_check-links.yml
```

### Don't

Branch one file on the event.
```yaml
# links.yml
on: [pull_request, schedule]
jobs:
  external:
    if: github.event_name == 'schedule'
```

---

## Repository differences are named steps

**Identifier:** `cs:ci.workflow.explicit_differences`

A behaviour only one repository has is a named step in that repository's own workflow, never a branch inside a shared action or workflow.

### Do

Name the extra step in the repository that needs it.
```yaml
- name: Build the implementations dataset
  uses: ./.github/actions/build-implementations-dataset
- uses: canonical/pragma-core/ci/actions/create-release@<sha> # v0.50.0
  with:
    files: pragma-implementations.ttl
```

### Don't

Branch on the repository inside a shared script.
```bash
if [ "$GITHUB_REPOSITORY" = "canonical/pragma-web" ]; then
  bun scripts/build-dataset.ts
fi
```

---

## No inline shell blocks

**Identifier:** `cs:ci.workflow.no_inline_shell`

Logic lives in a script file, not in a `run: |` block, so shellcheck reads it and it runs locally. A `run:` line calls one script or one command.

### Do

Call a script.
```yaml
- name: Detect affected browser suites
  run: .github/scripts/detect-browser-suites.sh
```

### Don't

Write the logic inline.
```yaml
- name: Detect affected browser suites
  run: |
    projects=$(bunx nx show projects --affected -t test)
    echo "projects=$projects" >> "$GITHUB_OUTPUT"
```

---
