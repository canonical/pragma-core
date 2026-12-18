# PR triage add-on

`desk-triage` creates a populated visual desk for a GitHub PR and issue queue.
Open `index.html` to work through Info, Progress, Graph, Topics, Reviews and
Sample. Filter the queue by repository, item kind and mergeability; open a topic
or a review to go from recommendation to supporting evidence.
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
in this repository. Build the desk in `triage-desk/` and shortlist five PRs. Do not
change anything on GitHub.” If the agent does not discover installed skills,
give it the output of `pragma skill lookup desk-triage` and the relevant files
from the skill folder.

The add-on ships instructions, a desk starter and a renderer you invoke explicitly.
Installing it does not contact GitHub to review a queue, run the renderer, install
a slash command, or grant an agent additional permissions. It does not change the built-in graph
or require a separate npm release. The add-on has no RDF of its own: if you
disable the default graph packs, keep at least one data pack configured or added.

To try the visual desk with example data, run this outside any existing desk,
using paths under the installed `desk-triage` skill folder:

```bash
node <skill-folder>/assets/render-desk.mjs <skill-folder>/assets/example-run.json triage-desk
```

Open `triage-desk/index.html`. The desk runs offline without Node.js, a server,
or a harness-specific plugin. For an existing generated desk, pass `--refresh`
to replace the data without overwriting the tabs or styles.
