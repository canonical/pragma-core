# Show an interaction

Identify the trigger, feedback and resulting state. Ask what happens if the
action is cancelled or repeated. Reuse an existing frame where possible. If a
state is missing, draw it from agreed behaviour or flag the open question.
A cut can otherwise disguise the gap.

A motion frame owns its snapshots and one scene. With the full Lit Desk
bundle available, this example uses the built-in motion player. The player
copies each snapshot’s contents into a shadow root. Keep gesture targets
and styles inside each snapshot. Check the target midway through a gesture.

```html
<desk-motion-frame id="complete" width="360">
  <div data-frame="before"><p class="task">Return library books</p></div>
  <div data-frame="after"><p>Completed. Undo</p></div>
  <script type="application/json">
    {
      "id": "complete-task",
      "title": "Complete a task",
      "steps": [
        {"frame":"before","hold":1000,"say":"One task remains."},
        {"do":"slide","on":".task","to":"end","depth":"deep","ms":1100},
        {"frame":"after","hold":2200,"say":"Undo is available."}
      ]
    }
  </script>
  <strong slot="caption">Slide to complete</strong>
  <p slot="notes">The task leaves the list. Undo restores it.</p>
</desk-motion-frame>
```

Use a selector that resolves to the intended control in the current snapshot.
Distinguish a pointer, a touch and a keyboard action where the distinction
matters. Show the key and resulting focus for keyboard movement. Captions
should explain what changes in time to read them.

Replay and step through the scene. Watch the intended target at narrow and
wide sizes. Check pause, keyboard operation and reduced motion. Keep the
sequence understandable without playback. When a desk uses `casts.json` or a
different player, preserve that source and adapt the scene to its conventions.
