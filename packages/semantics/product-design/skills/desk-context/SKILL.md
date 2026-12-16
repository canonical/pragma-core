---
name: desk-context
description: Create or maintain a context repository of numbered topics and autonomous desks. Use for collection setup, adding a topic, recording research or decisions, cross-desk views and index checks. Use desk-assemble for a single desk.
---

# Keep a collection of desks

## Choose the scope

Look up from the working directory for a README, INDEX.md, topics/ and a desks/
directory. Read the local contract, any AGENTS.md and one neighbouring topic
before editing. Follow existing paths, record formats and numbering. A custom
collection can keep its own structure. A single desk only needs `desk-assemble`.
This skill owns no tab.

## Start a collection

For a new directory, adapt this example to the owner's product and first question.

```sh
pragma create context transit-context --name "Transit" --topic "Route planning" --yes
```

Offer to install the shared interactive components once. Explain that they add
a searchable sidebar, breadcrumbs and reading controls. Add `--install` only
with agreement. For an existing collection reuse its runtime or linked package.
If the generated package is already declared, run `npm ci --prefix desks` with
a lockfile or `npm install --prefix desks` without one after approval. Keep the
lockfile and leave node_modules and runtime output ignored. HTML remains readable
with no packages. If installation fails, inspect the files already created and
retry only the installation.

For an existing repository, first identify its hand-edited directories and
local checks. Adopt only the requested pieces. Never scaffold over its root.

## Add a topic

1. Reuse an existing topic if it already owns the question. Otherwise allocate
   the next unused three-digit number after the highest one. Preserve old IDs.
   Write a README with a title, question, owner if known, and links to the desk
   and supporting records. Keep evidence in research/, rulings in decisions/
   and delivery notes in plans/ when that matches the local contract.
2. For a new desk, use `pragma create desk topics/002.search/exhibits/01.desk --name "Search" --tabs ladder,studio --yes`.
   Choose only the tabs needed. Follow the first desk's HTML head for the shared
   stylesheet, favicon, runtime and shell. Recalculate relative paths for nested
   pages. Keep the local desk.js and desk.css. Reuse one installation across desks.
3. Delegate design work to the appropriate method. Use `desk-map-journeys` for
   goals and ordered jobs, `desk-model-domains` for entities and actions,
   `desk-plan-ladder` for dependencies and `desk-run-studio` for alternatives.
   Keep the written evidence behind each interactive view. A studio proposal
   becomes a decision only when the owner rules on it.
4. Link new records from the topic README. Cite the evidence, date and status
   of decisions. Link superseded records in both directions. Keep old URLs.

## Maintain the directories

For the generated layout, copy a neighbouring article in desks/index.html for
a new desk, list every HTML exhibit in desks/pages.html and link delivery plans
in desks/plans.html. Use relative links. Preserve custom pages, ordering and
group labels. A new tab also needs its local desk.js entry. Leave authored
HTML untouched when refreshing the Markdown index.

Run `node tools/context.mjs index` when topic titles or paths change, then
`node tools/context.mjs check`. In other collections follow the local check
commands, including `node tools/check-desks.mjs` if separate. Open the directory
and follow a link to the new page. Check its local tabs with the shared runtime
unavailable and the breadcrumb back to All desks when enhanced.
