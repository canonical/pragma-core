# One editable plan

For a desk using the reading bundle, switch the package script from
`dist/reading.js` to `dist/desk.js` at the same version. Keep the desk’s
own navigation file `desk.js` in place. The inspector uses the first
`a[data-pr]` in a row. Leave additional reviews as ordinary visible links.

Keep the HTML visible. When using the full bundle, connect the chart explicitly
to the table or a containing section. Give each chart and task its own ID.
Use an ID such as `#delivery/T2` to link directly to the second task.

```html
<desk-plan-chart id="delivery" for="work" label="Reading tools"></desk-plan-chart>
<div style="overflow-x:auto">
<table id="work">
  <thead><tr><th>Task</th><th>Outcome</th><th>Needs</th><th>Status</th></tr></thead>
  <tbody>
    <tr id="T1" data-needs="" data-band="Design" data-kind="decision" data-state="done">
      <td class="n">T1</td><td><strong>Approve the navigation design</strong></td>
      <td data-title="Needs">None</td><td class="s">Done</td>
    </tr>
    <tr id="T2" data-needs="T1" data-band="Web" data-kind="pull-request"
        data-period="0.2" data-duration="2" data-state="doing">
      <td class="n">T2 <a data-pr href="https://github.com/canonical/pragma-web/pull/1927">PR #1927</a></td>
      <td><strong>Review reading controls</strong>
        <ul data-criteria><li>Keyboard users can reach every page.</li></ul></td>
      <td data-title="Needs"><a href="#T1">T1</a></td><td class="s">In progress</td>
    </tr>
  </tbody>
</table>
</div>
```

The rows illustrate a moment in a plan. Check live status before reusing data.
`data-needs` lists prerequisite IDs separated by spaces. Use `data-label` for
a shorter node title. A `data-pr` anchor carries the actual review URL. Check
the installed version supports it. The source link still works on its own.

Kinds include `code`, `infra`, `design`, `decision`, `experiment` and `pull-request`.
Use `chart.kinds` to supply a local label, symbol and optional colour. State
is separate. Use `planned` for pending work, `doing` for work underway, `done`
for finished work, `owner` for an owner decision and `apart` for set-aside work.
Unmet prerequisites can make a planned task show as waiting.

Make work under way (`doing`) stand out at a glance without hiding its kind: keep the kind's own colour and shape, add a stronger non-colour mark (such as outline weight, an edge bar, or label text) so it reads in greyscale and print, keep any motion still under `prefers-reduced-motion`, and state the legend once on the page. Let `state` drive the mark automatically rather than styling nodes by hand.

Draw an approval as `decision`. Keep it `planned` until everything it needs
is done, because `owner` shows as with the owner at once. Then use `owner`
while it waits, and `done` once it is passed, never before its condition is
met. One approved in advance stays `planned` until then. Write the commit it
approved in the row, or in the description of a JSON task. A design task is
`done` when its questions are ready for the approval. Use `owner` on it only
while a question stops its work. Link each ruling's record from that task.
Add a local kind such as `release` for the task that closes a cycle.
A finished check is `experiment` with
`done` and its finding in the row. Work left with another team is `apart`
and names the team. Link a code task's ID cell to its card. The chart's
inspector reaches that link through the source row. The plan chart's README
in `@canonical/lit-desk` lists every input.

Horizontal position shows dependency depth. `by-period` groups versions.
A task's `period` can name its release cycle. `period` can then hold no other
grouping, because the chart has no separate field for the cycle yet.
Try Details for the inspector and Hide done to read the remaining work.
Keep readable text for state and criteria. If the project already uses JSON,
`tasks` accepts objects with `id`, `label`, `needs`, `acceptanceCriteria`,
`pullRequest` (an absolute web URL) and `href` (source). A local
`script type="application/json"` can supply an array by ID. Generate the
readable fallback from that source when practical.

## Several task graphs

A plan can span task graphs kept by different people. A task graph is a set
of work nodes and what each needs, in no particular order. Keep each one as a
JSON file of facts and draw the table and the chart from the files. An ID is
local to its file. Write a node of another graph as `graph:id`.

```json
{ "graph": "build", "title": "Build", "owner": "the builders",
  "nodes": [
    { "id": "B1", "kind": "code", "label": "Read a record", "needs": ["spec:S3"] },
    { "id": "api", "kind": "graph", "graph": "api", "label": "The API", "needs": ["B1"] },
    { "id": "B2", "kind": "code", "label": "Ship", "needs": ["api:A4"] }
  ] }
```

Read every file first, then assign one manifest. The chart makes no request.

```js
chart.manifest = { title: "Build", compose: [spec, build], link: { api } };
```

`compose` draws every node of those graphs in one chart. Use it for graphs
people read together. `link` draws each of those graphs as one node, a doorway
to the whole graph. Use it for work someone else owns. The reader can step
inside a doorway, or expand it into a lane of its own and collapse it again.
A node of kind `graph` places the doorway and states what it needs. A task
may wait on the whole linked graph or on one node inside it.

In a table, a linked graph is one row with `data-kind="graph"` whose ID is
the graph's name. The package ships `graph.schema.json` and `plan.schema.json`
beside the chart. Task graphs need version 0.53.0 or later.

## A card for one unit

`desk-implementation-card` shows one version of the specification of a unit
of work. Approval applies to that version, so the card says whether it is
approved and by whom. A later version supersedes an earlier one, and the
earlier card stays readable. Write the card as an article inside the element
so the page reads without scripts, then set its `card` property. The element
is experimental and its fields may change in any release. It needs the full
bundle at version 0.53.0 or later.
