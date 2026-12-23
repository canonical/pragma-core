---
name: desk-plan-ladder
description: Plan delivery work, dependencies, decisions, effort and pull requests. Update an existing plan from repository evidence or discuss the critical path.
---

# Plan delivery

Read the brief and relevant evidence first. Recommend a direction, explain why
and ask which design preferences or constraints should override it. Adapt the
example below to the brief. **Wait for a reply before designing or editing.**
One check-in can cover several skills. Proceed directly only on choices the
author already approved or explicitly delegated. Revisit new decisions that
change the agreed direction.

> I’d organise work by outcome, link existing pull requests and keep the release decision visible. Which milestones, review boundaries or estimates should I respect?

## Understand the work

Ask what someone should be able to do after delivery and how they will tell.
Read local decisions, existing plans, branches and available tracker evidence.
Reuse the team's language. Keep uncertain scope, approval, implementation,
merge and release distinct. A green check alone cannot establish publication.

Work backwards from an outcome when it helps. Group tasks by workstream.
Give each a stable ID and a short label. For a consequential task, explain
what it brings together, what it leaves out, its prerequisites and observable
acceptance criteria. Identify who can resolve a decision. A task that is not
code may need only a row. Respect the team's review process.

## One task, one card

A code task is one pull request and has exactly one card, under the same ID.
This link must always hold. Work that needs two pull requests is two tasks.
To meet a size limit, fold small tasks in the graph first, then write the card
for the folded task. Never keep fine tasks in the graph with coarser cards
beside them, and never number cards apart from tasks. When a card changes
shape, change its task in the same edit, and the reverse.

Other tasks stay in the graph without a card. A decision taken links to its
record and shows as done. A decision still open carries its question and any
recommendation, and waits on its owner. A check or experiment carries what it
found. A study carries its question and result. Work left with another team
shows as set apart and names that team. Cards are for implementation: do not
force other tasks into the card form, and when you repair a card, keep what
was not at fault. If a card hides an open point only the owner can settle,
lift it out as a decision task the card waits on.

```text
Before  graph: B1 B2 B3 B4 D1   cards: C1 (B1, B2), C2 (B3, B4)
After   graph: B1 B3 D1         cards: B1, B3
        B1 now holds the old B1 and B2, B3 the old B3 and B4.
        D1, a decision taken, stays in the graph with no card.
```

## Make the order legible

Ask whether a dependency is real or merely a scheduling preference. Independent
tasks can proceed together when prerequisites are met. Distinguish release
periods from dependency depth. Estimate in consistent units and separate
engineering effort from queue time and calendar commitments.

The critical path is a longest remaining chain under the stated assumptions.
Check blocked decisions, uncertain estimates, competing chains and available
people before predicting dates. Explain what would change your conclusion.
Read [a worked comparison](planning.md) when estimating or reconciling trackers.

## Keep the evidence close

For a desk use `tab.json` as a starting point and `desk-assemble` for integration.
Preserve existing Plan or Ladder pages, custom lanes, deep links and source data.
In a collection link a new plan from All plans. Prefer a readable table as
the source for a new plan. Give pull request links and one-word states (`planned`, `doing`, `done`, `owner`) their own columns—add only a short blocker phrase after the state, never a paragraph, and keep one PR per row. After multiple rulings between editions, add a compact rulings-since-last-edition table mapping each ruling ID to the tasks it changed, and clear stale blocker notes. Use the chart automatically where available and
suitable. Otherwise offer the installation or stay with HTML. See `components.md`
in `desk-assemble` for loading options.

[Chart inputs](chart.md) shows task types, acceptance criteria, PR metadata
and deep links. Link actual reviews wherever the reader needs them. Confirm
their state against the repository and label anything you could not verify.
A plan records work. Starting implementation, creating tickets or publishing
requires the corresponding authority.

Check duplicate IDs, missing prerequisites, cycles and obsolete links. Check
that every code task has a card under the same ID, that no card regroups
tasks, and that tasks without a card are of a kind that needs none. Open
a deep link, inspect its source row, and compare the no-script view. Confirm
that completed cards and historical decisions are still reachable.
