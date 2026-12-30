---
name: desk-assemble
description: Create or change a standalone product desk, its Info page, navigation or custom pages. Use desk-context for a collection.
---

# Make a desk

A desk is a folder of pages the author can take apart. A single page can be enough.
Start from their question, vocabulary and visual language. Everything below is a
starting point except the technical requirements of the features they choose.

## Check in before designing

Read the brief, Info, local instructions and a representative page first. Look for
decisions already made, including what the author wants left alone. Offer a specific
direction, explain the trade-off and ask which design preferences should override it. **Wait for the author's reply
before designing or editing.** An already approved direction or explicit delegation
covers the choices it addresses. A request to create something by itself leaves
design preferences open. Silence is not approval.

> I'd keep the existing typography and add a single Notes link beside Info.
> That keeps the desk small. Should I use that approach, or is there a convention
> you'd like me to follow?

Ask the most consequential question first. In a guided interview, ask for a real
example, reflect it back and let the next question follow from the answer. Offer
plausible alternatives with a recommendation when they help. Avoid repeating the
interview at each handoff. Revisit the brief if a new choice changes the direction.
For a tutorial, work through an example the reader can edit. For a question about
the design, answer it and leave files alone.

## Start small

- Existing desk? Follow a neighbouring page. Check for native links or
  `navigationItems` in `desk.js`. Preserve custom pages, URLs, nested links, styles
  and local generators. Edit the source of a generated page.
- New desk? `pragma create desk notes --name "Notes" --yes` starts with Info.
  Add only useful tabs, e.g. `--tabs journeys,language,frames`. The CLI flag accepts
  generator defaults. It says nothing about approval of a design.
- Without the CLI, adapt [the starter](starter/README.md) or write a standalone
  HTML page. A dedicated Motion page, a free-form essay and a hand-built index
  are all reasonable. Keep ordinary links available from disk.

## Suggested reading order

| Rank | Page | Skill |
| --- | --- | --- |
| 0 | Info | `desk-assemble` |
| 10 | Journeys | `desk-map-journeys` |
| 20 | Language | `desk-model-language` |
| 30 | Domain | `desk-model-domains` |
| 40 | Settings | `desk-model-settings` |
| 50 | Blocks | `desk-map-blocks` |
| 60 | Frames | `desk-draw-frames` |
| 70 | Studio | `desk-run-studio` |
| 80 | Plan | `desk-plan-ladder` |

Start anywhere. A skill's `tab.json` suggests a new page's filename and words.
Authored navigation determines the actual order. A custom page needs no skill.
Link each new page from Info with an ordinary anchor so readers can reach it
even when the interactive menu is unavailable.
For collections see `desk-context`.

## Keeping order as the desk grows

A desk is memory that people and agents read back, so its order matters: a
newcomer should be able to tell what is current from what is history. That order
erodes quietly, one reasonable addition at a time, until the menu reads like a
log. When a desk starts to feel that way, say so and suggest a tidy-up. A small
desk needs none of this, and the author's order always wins.

A few habits help:

- Before adding a page, decide where it belongs: a new subject, or one more
  entry in a series such as rounds or studies. Pages added without a place pile
  up at the top level.
- Separate the pages you keep current (Journeys, Settings, Plan) from those that
  record a moment (a Studio round, a study, a handover). Two headings in the
  menu, or two `presentational` entries in `navigationItems`, tell a reader
  which to trust as current. Name current pages for their subject, and give
  dated ones an order that lasts: a number for rounds, since they are cited and
  replaced, or the opening date for research, since it ages.
- Give each series a folder of its own: `studio/`, `research/`, `handovers/`.
  The desk's root then holds only the current pages, and a series can grow
  without crowding them. With the number or date first in each file name, the
  folder lists its entries in order. A page in a folder reaches `desk.js` and
  the stylesheet one level up.
- When a dated page closes, carry its findings to the subject's current page, so
  there is still one place to look.
- Give each fact one home and link to it. An open item kept in both Plan and a
  handover will only be updated in one. Likewise, draw counts from their source
  where you can, because typed ones go stale first.
- Lead with what a returning reader wants: where things stand, which Info can
  cover, and what awaits a decision.
- Tidy without losing anything: regroup the menu before moving files, keep
  addresses, and leave a note on a retired page saying what replaced it.

## Editing the desk

Copy the nearest page shell. Give the page a descriptive title and heading.
A short introduction can share a `header` with a visible `dl` of status, sources,
edition or other useful facts. Omit irrelevant fields. Keep breadcrumbs in the
toolbar. Plain pages use ordinary links. For interactive pages add an entry like
`{ "key": "notes", "label": "Notes", "url": "notes.html" }` to `navigationItems`.
Paths resolve from the desk script. Use `items` for children. `mode` can be
`tree` or `drill`. Grouping and IDs are optional. See [the schema](desk.schema.json).

Use ordinary HTML for content. The classless stylesheet groups tracks in fours.
Editorial sections use up to eight, with metadata in the final four when space
allows. Tables, illustrations and galleries can use the full grid. Keep vertical
scrolling on the page. Put horizontal scrolling on an oversized exhibit itself.
A whole section with overflow set to auto can shrink into a tiny scroll area.

### The icon

Draw `favicon.svg` for this product or topic if it needs an icon. Reuse the same
file for the browser tab and the menu. Check the silhouette at 16px in both themes.
Reserve the image dimensions so the title stays put.

## Decisions and evidence

Use the author's existing record, whether on Info or elsewhere. Keep a proposal
distinct from an accepted decision. Cite its source and preserve identifiers when
a decision changes. Link the replacement. Carry forward unanswered questions.
Update visible status when it changes. Where the folder keeps a `log.md` for contributors' notes, append a line when the desk changes. Avoid rewriting the rest of the desk.

## Optional tools

Read [delivery and components](components.md) when adding an interaction or
troubleshooting loading. Preserve the current delivery mode. In a plain desk,
offer an installation only when it would help and the author is open to it.
Keep the page useful without the component.

Open the changed page from disk and follow the real links to it and back. While editing, a static server that reloads on change is handy; use one that serves the files as they are and bundles nothing.
Check keyboard access, narrow and wide layouts, and the fallback with scripts
off. Report what changed, where to see it and any unresolved choices.
