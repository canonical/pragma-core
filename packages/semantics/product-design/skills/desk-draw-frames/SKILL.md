---
name: desk-draw-frames
description: Draw product views and states in HTML, compare stills, or animate an interaction as a captioned sequence. Use for individual frames, galleries and motion clips.
---

# Draw frames and interactions

Read the brief and relevant evidence first. Recommend a direction, explain why
and ask which design preferences or constraints should override it. Adapt the
example below to the brief. **Wait for a reply before designing or editing.**
One check-in can cover several skills. Proceed directly only on choices the
author already approved or explicitly delegated. Revisit new decisions that
change the agreed direction.

> I’d show the task before and after completion side by side. A short clip could clarify when Undo appears. Which devices, visual conventions or timing should I use?

## Choose a useful representation

Ask which moment a reader needs to understand and what they should notice.
Look at the existing product, content, design files and journeys. A screenshot
can be evidence. Editable HTML is useful for changing states, resizing a view
and targeting a control. Be clear about which design is agreed and what remains
speculative. `desk-run-studio` can use these techniques for open questions.

- A still shows one state clearly.
- Neighbouring frames make a small difference easy to inspect.
- A playable sequence helps when timing, continuity or feedback matters.
  See [motion](motion.md) for a working scene.

Keep an existing Motion page if that suits the desk. A new Frames page can
mix all three. Follow `desk-assemble` for integration and `tab.json` for a
starting point. A single figure with a caption can stand alone.

## Draw the situation

Use realistic copy, data density and component states. Ask what happens with
no results, long names, interrupted loading, a failure or a second actor when
these could change the design. Include focus and recovery when they explain
the interaction. Show the surrounding page when it affects the decision.

Choose stable anchors such as `list.empty` and `list.selected`. A short caption
can identify the state, what changed and the job it serves. If a design lives
elsewhere, link its exact view and revision. Keep existing catalogue IDs and
update the source of generated frames. Check links from journeys and clips.

## Compose a gallery

Two native figures can show a change on their own.

```html
<figure><p>No tasks yet.</p><figcaption>First visit</figcaption></figure>
<figure>
  <label><input type="checkbox"> Return library books</label>
  <figcaption>First task saved</figcaption>
</figure>
```

Keep the native figures readable in document order. When the components are
available, put `desk-frame` and `desk-motion-frame` directly inside `desk-gallery`.
Try `pairs` for comparisons, `wall` for scanning, or a single wide exhibit for
detail. Let each frame keep its own proportions. Size the drawing from its real
content and place the caption outside it.

```html
<desk-gallery layout="pairs">
  <desk-frame id="list.empty">
    <p>No tasks yet. Add a task to get started.</p>
    <strong slot="caption">First visit</strong>
  </desk-frame>
  <desk-frame id="list.ready">
    <label><input type="checkbox"> Return library books</label>
    <strong slot="caption">First task saved</strong>
  </desk-frame>
</desk-gallery>
```

Walk the interaction at the intended size. Check cropped content, excess space,
caption placement, keyboard focus and the first and last states without scripts.
If the transition reveals a missing design decision, bring that question back.
