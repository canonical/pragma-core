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
      <td class="n">T1</td><td><strong>Choose navigation</strong></td>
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

Draw a decision taken as `decision` with `done`, and link its record from
the ID cell. Draw one still open as `decision` with `owner`, with its question
and any recommendation in the row. A finished check is `experiment` with
`done` and its finding in the row. Work left with another team is `apart`
and names the team. Link a code task's ID cell to its card. The chart's
inspector reaches that link through the source row. The plan chart's README
in `@canonical/lit-desk` shows the same patterns.

Horizontal position shows dependency depth. `by-period` groups versions.
Try Details for the inspector and Hide done to read the remaining work.
Keep readable text for state and criteria. If the project already uses JSON,
`tasks` accepts objects with `id`, `label`, `needs`, `acceptanceCriteria`,
`pullRequest` (an absolute web URL) and `href` (source). A local
`script type="application/json"` can supply an array by ID. Generate the
readable fallback from that source when practical.
