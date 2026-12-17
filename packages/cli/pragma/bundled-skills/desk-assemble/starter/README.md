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
- Add a page to navigationItems in desk.js, copy a sibling page, and update its header. Link archived pages from Info.

## The skills that fill its tabs

Each is a skill an agent can run, with this desk or without one. Run in this folder, a
skill finds `desk.js`, adds its tab if it is missing, and fills it.

| Tab | Skill | What it does |
|---|---|---|
| Journeys | `desk-map-journeys` | Who uses the product, what each of them needs to get done, and in what order: personas, their jobs, and the journeys that string the jobs together. Every other tab is judged against this one. |
| Domain model | `desk-model-domains` | How the product is divided: its domains, the paths a reader takes through them, the views each path shows, and the layouts those views share, compared across more than one way of dividing it. |
| Settings | `desk-model-settings` | What the product lets its people change, written once: each setting with who holds it, what it takes, what it starts as, what it depends on, and the journey that needs it. |
| Blocks | `desk-map-blocks` | The layouts, patterns and components the product's views need, each read against the design system: what it reuses, what it adds of its own, what it proposes, and why. |
| Frames | `desk-draw-frames` | The product's views drawn in real HTML, one frame per view and state, each named so a ruling, a clip or a conversation can cite it. |
| Motion | `desk-animate-frames` | Short clips of the interactions between frames: a tap, a slide, a scroll, typed words, one clip per journey, with one symbol per kind of interaction and a caption per step. |
| Signage | `desk-design-signage` | The small fixed set of signs (a colour, a rule, a letter, a mark, a place) that mean the same thing in every view, and the rules for using them. |
| Ladder | `desk-plan-ladder` | How the product gets built: the work in lanes, each rung one pull request or one decision, with a card that says what it brings together, what it leaves out, what it waits for and how to tell it is done. |
| Studio | `desk-run-studio` | Where open questions are explored before they are decided: rounds of drawn options that commit to nothing, each ending in questions, with a ledger of what was asked, ruled and carried forward. |
| Info | `desk-assemble` | Keeps the desk itself: its list of tabs, the head of each, Info with its decisions and open questions, and the archive. |

The skills come with the `@canonical/product-design` package. With the `pragma` command
installed, `pragma skill lookup <skill>` reads one, and `pragma setup skills` adds them
to the folders your agent reads skills from. Without it, copy the folders under
`skills/` in that package into those folders.
