# @canonical/product-design

Design in editable HTML. Open a desk directly from disk, keep a custom page
or combine several desks in a hand-written collection.

## Get started

```sh
pragma create desk notes --name "Notes" --tabs journeys,language,frames --yes
pragma create context transit-context --name "Transit" --topic "Route planning" --yes
```

Use either command independently. The default loads pinned reading tools and
styles from jsDelivr. Use `--plain` for native HTML and CSS or `--local` to
install packages locally. Open notes/index.html or transit-context/desks/index.html.
The [starter](skills/desk-assemble/starter/README.md) includes a custom page.

## Choose a skill

Use `desk-assemble` for Info, custom pages and navigation. Use `desk-context`
for a collection, its topic records and cross-desk views. The assistant reads
the available evidence, gives a recommendation and checks for design preferences
before making changes. Approve, override or delegate the choices. Ask for a
guided interview to work through them together.

| Page | Skill | Purpose |
| --- | --- | --- |
| Journeys | `desk-map-journeys` | Who uses the product, what they want to accomplish and which steps they share. |
| Language | `desk-model-language` | The words people use, the actions they can take and the signs that communicate meaning. |
| Domain | `desk-model-domains` | What exists in the product, how it changes and where people encounter it. |
| Settings | `desk-model-settings` | What people can change, who controls each choice and how defaults apply. |
| Blocks | `desk-map-blocks` | Which parts of a view can use existing building blocks and which need local design. |
| Frames | `desk-draw-frames` | Views and states shown as stills, comparisons or playable interactions. |
| Studio | `desk-run-studio` | Open design questions explored through sketches, comparisons or working prototypes. |
| Plan | `desk-plan-ladder` | Delivery work, decisions and dependencies, with links to the changes in progress. |
| Handovers | `desk-write-handover` | What each person or session left for whoever takes over: the state of the work, what is owed and what to do first. |

Start with any question. The order is a suggestion for new desks. Keep existing
URLs, dedicated motion or signage pages and local workflows. Each skill can
also work on a standalone document. Use `pragma skill list` for discovery
and `pragma skill lookup desk-model-language` to read a skill.

## Development

```bash
bun run check
bun run test
```

The tests check skill names, links, tab declarations and the starter pages against the files shipped in the package.

## License

LGPL-3.0
