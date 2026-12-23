---
name: desk-map-journeys
description: Discover people’s goals and model shared jobs, journeys and handoffs. Use when exploring how people get work done or checking existing flows.
---

# Map journeys

Read the brief and relevant evidence first. Recommend a direction, explain why
and ask which design preferences or constraints should override it. Adapt the
example below to the brief. **Wait for a reply before designing or editing.**
One check-in can cover several skills. Proceed directly only on choices the
author already approved or explicitly delegated. Revisit new decisions that
change the agreed direction.

> I’d trace a recent real attempt and separate what the person needed from how the current screen works. Whose experience should anchor this, and what should I preserve?

## Interview from a real event

Ask what triggered the work, who noticed, what they did next and how they knew
they could stop. Follow the answer, particularly interruptions, workarounds and
handoffs. For existing products bring candidate journeys from observations,
tickets, research or code. Label inference as such. A menu lists destinations
but leaves the person's purpose open.

A persona can be a role someone takes for a few minutes. Describe its interests
in the organisation's words. One person can act as both reviewer and maintainer.
An access level alone tells you little about a goal.

## Connect jobs

Phrase a job so it survives a redesign. “Find which releases stalled” survives
a move from a dashboard to a digest. Capture the information or decision that
finishes it. Keep deferred and external jobs visible when they explain a gap.

Share the same job wherever the outcome is the same. People can also share an
entire journey. Split the journey when the path, intent or stopping condition
meaningfully diverges. Show the fork or handoff. Preserve IDs and links when
updating an existing `journeys.json` or hand-written map.

## Show the path

A list works for sequence, a matrix for coverage and a graph for shared work.
See [a shared journey](journey-graph.example.html). With the full bundle, set
`jobs` and `journeys` on `desk-journey-map`. A journey accepts `persona` or
`personas` and ordered `steps` with `job` and an optional `frame` link.
Try `view="lines"` for order or `view="grid"` for coverage.

Use `tab.json` for a new page and `desk-assemble` for delivery choices. Retain
a readable account without scripts. Walk the journey as each participant.
Where does someone have to remember a fact or leave the product? Check that a
shared job is still reachable from each path and links to the intended state.
