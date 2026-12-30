---
title: Adoption tracker desk
---

# Adoption tracker desk

The design of Adoption tracker, one tab per subject, in plain HTML that people and agents both
read. Every tab says what it is for, how far it is and who fills it, even while it is
empty, so the next person or agent to arrive knows where things stand.

## Open it

Open index.html from disk. The reading tools and styles load from cdn.jsdelivr.net. Links and content remain local.

## Work on it

- **Read first.** Read Info (`index.html`), then the head of the tab you will work on.
  Match the file path to its link in desk.js. Read the visible Status, Skill and Sources fields where present.
- **Fill a tab.** Write under its head, and set its state. Its skill, below, knows how.
- Add a page to navigationItems in desk.js, copy a sibling page, and update its header. Link new and archived pages from Info with ordinary anchors so they work without scripts.

## The skills that fill its tabs

Use `desk-assemble` for Info or a custom page. Ask for the subject you need. The assistant proposes a direction and checks your preferences before designing, unless you already approved or delegated it.

| Tab | Skill | What it does |
|---|---|---|
| Journeys | `desk-map-journeys` | Who uses the product, what they want to accomplish and which steps they share. |
| Language | `desk-model-language` | The words people use, the actions they can take and the signs that communicate meaning. |
| Domain | `desk-model-domains` | What exists in the product, how it changes and where people encounter it. |
| Settings | `desk-model-settings` | What people can change, who controls each choice and how defaults apply. |
| Blocks | `desk-map-blocks` | Which parts of a view can use existing building blocks and which need local design. |
| Frames | `desk-draw-frames` | Views and states shown as stills, comparisons or playable interactions. |
| Studio | `desk-run-studio` | Open design questions explored through sketches, comparisons or working prototypes. |
| Plan | `desk-plan-ladder` | Delivery work, decisions and dependencies, with links to the changes in progress. |
| Handovers | `desk-write-handover` | What each person or session left for whoever takes over: the state of the work, what is owed and what to do first. |

The skills come with the `@canonical/product-design` package. With the `pragma` command
installed, `pragma skill lookup <skill>` reads one, and `pragma setup skills` adds them
to the folders your agent reads skills from. Without it, copy the folders under
`skills/` in that package into those folders.
