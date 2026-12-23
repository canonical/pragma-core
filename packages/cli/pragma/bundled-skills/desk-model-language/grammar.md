# A small grammar

For a few actions, an ordinary table may be clearest. For a larger vocabulary,
`desk-grammar-table` lets readers select a verb across its targets or inspect
one binding. Use the existing bundle if available. See `desk-assemble` for
component delivery and installation choices.

```html
<desk-grammar-table id="tasks">
  <ul>
    <li>Open a list or task with Enter.</li>
    <li>Complete a task with its checkbox.</li>
    <li>Reopen a completed task with the same checkbox.</li>
  </ul>
</desk-grammar-table>
<script>
  const grammar = document.getElementById("tasks")
  grammar.entities = [
    {name: "list", vital: "Number of open tasks"},
    {name: "task", glyph: "Checkbox", home: "List"}
  ]
  grammar.verbs = [
    {name: "open", on: ["list", "task"], force: "navigate", key: "Enter"},
    {name: "complete", on: ["task"], force: "edit", gesture: "Check"},
    {name: "reopen", on: ["task"], force: "edit", gesture: "Uncheck",
     note: "Available only after completion."}
  ]
</script>
```

Use stable IDs when names collide. An action like “back” can have an empty
`on` list. A force groups actions by intent, a register can describe a local
family, and a hint explains the interaction. The built-in Details toggle
keeps selection when closed. `hide-details` starts it closed.

Try selecting a verb and one of its dots, then filter by force. Compare the
result with the fallback. Preserve the source of a binding and distinguish
observed behaviour from an idea for a future shortcut.
