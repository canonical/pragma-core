---
name: desk-context
description: Create or maintain a context repository of numbered topics and autonomous desks. Use for collection setup, adding a topic, recording research or decisions, cross-desk views and index checks. Use desk-assemble for a single desk.
---

# Keep a collection of desks

## Check in before designing

Look up from the working directory for a README, INDEX.md, topics/ and a desks/
directory. Read the local contract, any AGENTS.md and one neighbouring topic
before editing. Follow existing paths, record formats and numbering. A custom
collection can keep its own structure. A single desk only needs `desk-assemble`.
Recommend a structure, explain why and ask which design preferences or
conventions to keep or change. One check-in can cover several skills. Wait for a
reply before designing or editing unless the author already approved the
direction or explicitly delegated it. For example, “I’d keep your current
folders and add a hand-written plans index. Would you prefer a different
entry point?” Follow up on what should remain private, independent or shared.

## Start a collection

For a new directory, adapt this example to the owner's product and first question.

```sh
pragma create context transit-context --name "Transit" --topic "Route planning" --yes
```

Default styles and controls come from cdn.jsdelivr.net. Use `--plain` for local HTML and CSS only. Use `--local` for npm-managed assets and offer to run `npm install --prefix desks` once. Commit its lockfile. On subsequent checkouts run `npm ci --prefix desks`. Reuse the same installation across desks.

For an existing repository, first identify its hand-edited directories and
local checks. Adopt only the requested pieces. Never scaffold over its root.

## Add a topic

1. Reuse an existing topic if it already owns the question. Otherwise allocate
   the next unused three-digit number after the highest one. Preserve old IDs.
   Write a README with a title, question, owner if known, and links to the desk
   and supporting records. Keep evidence in research/, rulings in decisions/
   and delivery notes in plans/ when that matches the local contract.
2. For a new desk, use `pragma create desk topics/002.search/exhibits/01.desk --name "Search" --tabs studio,plan --yes`.
   Match the existing delivery flag (`--plain` or `--local`). For a shared local install, remove the newly scaffolded redundant child package.json and .gitignore after adjusting the asset paths. Preserve the link back to All desks.
   Choose only the tabs needed. Follow the first desk's HTML head for the shared
   stylesheet and runtime. Reuse each desk’s favicon.svg for its own menu icon and browser tab. Recalculate relative paths for nested
   pages. Keep the local desk.js and desk.css. Reuse one installation across desks.
3. Delegate design work to the appropriate method. Use `desk-map-journeys` for
   goals and ordered jobs, `desk-model-language` for words, signs and actions,
   `desk-model-domains` for boundaries and behaviour,
   `desk-plan-ladder` for dependencies and `desk-run-studio` for alternatives.
   Keep the written evidence behind each interactive view. A studio proposal
   becomes a decision only when the owner rules on it.
4. Link new records from the topic README. Cite the evidence, date and status
   of decisions. Link superseded records in both directions. Keep old URLs.

## Maintain the directories

For the generated layout, copy a neighbouring article in desks/index.html for
a new desk, add its home and SVG to desks/desk.js if present and link delivery plans
in desks/plans.html. Use relative links. Preserve custom pages, ordering and
group labels. A new tab also needs a navigationItems entry or native link. Leave authored
HTML untouched when refreshing the Markdown index.

Run `node tools/context.mjs index` when topic titles or paths change, then
`node tools/context.mjs check`. In other collections follow the local check
commands, including `node tools/check-desks.mjs` if separate. Open the directory
and follow a link to the new page. Check its local tabs with the shared runtime
unavailable and the breadcrumb back to All desks when enhanced.
