# PR triage add-on

`desk-triage` turns one GitHub item or a backlog into a read-only decision report.
It keeps the shortlist separate from the full inventory, groups items that need
the same decision, and puts the recommendation before the supporting evidence.
It works with a GitHub integration, the API, or GitHub CLI and does not require a
particular agent harness.

From a project with `pragma.config.ts` (at minimum `export default {};`):

```bash
pragma add https://github.com/canonical/pragma-core.git --subpath packages/semantics/pr-triage
pragma skill lookup desk-triage
pragma setup skills --local
```

From a checkout of this repository, use `pragma add ./packages/semantics/pr-triage`
instead. To try local edits from a different project, copy the add-on directory
inside that project before adding it by path. Git installs are pinned to a commit;
add `--rev <full-commit>` to select a specific revision. Commit the project lock
to share the pin, not the harness symlinks. For use outside a project, add with
`--global` and use `pragma setup skills --global`.

Ask your agent, for example, “Use `desk-triage` to triage the open PRs and issues
in this repository. Give me a shortlist of five and an offline report. Do not
change anything on GitHub.” If the agent does not discover installed skills,
give it the output of `pragma skill lookup desk-triage` and the relevant files
from the skill folder.

The add-on contains instructions and templates only. Installing it does not
contact GitHub to review a queue, run a script, install a slash command, or
grant an agent additional permissions. It does not change the built-in graph
or require a separate npm release. The add-on has no RDF of its own: if you
disable the default graph packs, keep at least one data pack configured or added.
