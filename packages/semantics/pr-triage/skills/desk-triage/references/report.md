# Visual desk data contract

Keep one run JSON per observation time. The desk's tabs use the same inventory
and review data. For a new desk, pass the JSON and the new directory to
`node <skill-folder>/assets/render-desk.mjs`. Open the resulting `index.html`
directly from disk; no server is needed. The bundled
[`example-run.json`](../assets/example-run.json) is for trying the renderer,
not for padding real runs.

| Level | Record |
| --- | --- |
| Run | Repository scope, observation time, source, limits, inventory and research coverage |
| Topic | Stable name, grouping rule, items in dependency order, unsorted exceptions |
| Item | Full ID, URL, kind, observed state, topic and placement reason, currentness, evidence and references |
| Decision | Recommendation and why; actual ruling and source only if confirmed |
| Follow-up | Next step, owner (confirmed or proposed), due/check-back date; explicit unknowns |
| Review | Reviewed head and base, linked issue coverage, checks, reviewer assessment, full review |

The example issue remains open because the draft PR only covers part of it. The
draft is visible in the graph and can be shortlisted for feedback, not approval.

## Input shape

- Required: `fetched` ISO timestamp, `repos` (full `owner/repo` strings),
  `defaultBranches` keyed by repo, `prs`, `issues`, and `edges`.
- Each item has `id` (`owner/repo#number`), `repo`, `number`, GitHub `url`,
  `title`, `created`, `author`, and `labels` (strings). Issues also have
  `assignees`. PRs also have `draft`, `head`, `base`, `mergeable` (`MERGEABLE`,
  `CONFLICTING`, or `UNKNOWN`) and, when available, `mergeState`, `sha`, and
  check state. Do not infer one GitHub state from another.
- Edges are `{kind, from, to}`: `link` means verified GitHub closing link to an
  in-scope issue; `stack` means a PR is based on another PR's head. Keep ordinary
  mentions, out-of-scope issues, and ambiguous links in research or `limits`.
- `research` is keyed by item ID. Use `about`, `done`, `current` (`status`,
  `evidence`), `action`, `actionWhy`, `nextSteps` (strings), `followUp`
  (`nextStep`, `owner`, `date`), `facts`, `standards`, `lesson`, `researched`,
  and optional `conflict`. Missing verified owner/date stay unknown.
- `reviews` is an ordered array with one record per shortlisted PR. Use `id`,
  `issues` (`id`, `url`, `coverage`), `mergeability`, `action`, `why`, `head`,
  `base`, optional `conflict`, and the full sections `summary`, `blockers`,
  `suggestions`, `nitpicks`, `comments` as plain text. Do not fill the review
  sections if the PR has only been screened.
- `sample` contains researched item IDs. `limits`, `rulings` and `questions`
  are lists of strings. Include source and date in confirmed rulings.
- `topicRules` is optional; the bundled rules apply when omitted. Store any
  chosen rules and `topicOverrides` (item ID to topic ID) in the run. Keep the
  desk's existing values on refresh, even when a new heuristic disagrees.

Use plain text, not pasted HTML. The desk renders GitHub content as text. Pass
`--refresh` to replace only `triage-data.js` in a desk created by the renderer.
Omit topic rules, overrides, rulings and questions to preserve the previous values.
Keep the prior run JSON for history. If unsure, generate a sibling desk and compare it.
