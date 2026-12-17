# @canonical/product-design

Skills for designing a product before it is built. Each skill fills one subject of a product's design, and the subjects can sit together on a desk: a folder of plain HTML pages, one tab per subject, that the product's people and agents both read.

The package holds skills and the files they start from. It carries no ontology: what the skills write is HTML and JSON beside the pages, and how that relates to the design-system graph is an open question that `desk-design-signage` states for its own part.

## Start a collection

Run `pragma create context transit-context --name "Transit" --topic "Route planning" --yes`.
Open `transit-context/desks/index.html` from disk. Add `--local` to declare
the optional shared components. Use `desk-context` to maintain the repository
and `desk-assemble` for each desk.

## The skills

| Skill | Produces | Tab |
|---|---|---|
| `desk-context` | Topic records, directories and cross-desk plans | None |
| `desk-map-journeys` | Personas, jobs and journeys | `journeys` |
| `desk-model-domains` | Domains, paths, views and layouts, judged against the journeys | `domain` |
| `desk-model-settings` | One settings schema: who holds each setting, what it takes, its default, what it depends on | `settings` |
| `desk-map-blocks` | The blocks the views need, read against the design system's ontology: reused, extended, proposed or kept in the application | `blocks` |
| `desk-draw-frames` | A catalogue of frames: one per view and state, in real HTML | `frames` |
| `desk-animate-frames` | Clips of interactions, played over the frames | `motion` |
| `desk-design-signage` | A register of signs and the rules they obey (a working draft) | `signage` |
| `desk-plan-ladder` | The work in lanes of pull requests, each with a card the owner approves; optionally mirrored into Jira, Linear or GitHub | `ladder` |
| `desk-run-studio` | Rounds of explorations that commit to nothing, and a ledger of their questions | `studio` |
| `desk-assemble` | Individual desk, tab list and Info with the rulings | `info` |

Read them through the CLI:

```bash
pragma skill list
pragma skill lookup desk-assemble
```

## How the skills fit together

- **A tab stands alone.** Every skill's page opens by itself, from disk. No skill needs a desk; without one, it writes its page wherever the operator says.
- **A skill finds the desk.** A desk exists where `desk.js` declares `navigationItems` or a plain desk links its pages in native navigation. A skill that finds one reads Info and its own tab's head first, adds its tab to the list if it is new, and writes its page.
- **Every tab explains itself.** A tab opens with a head that says what it is for, how far it is (`empty`, `draft`, `settled`) and who fills it, even before it holds anything. Each skill declares its tab's words once, in `tab.json` beside its `SKILL.md`.
- **Info keeps the rulings.** Every decision has an identifier and a state (`ruled`, `proposed`, `open`), so the next session can cite it and the next agent can read where things stand.
- **One list orders the tabs.** The order of `navigationItems` in `desk.js` is the order of the tabs. Info is first and the studio last; a new tab lands by its skill's rank. A product adds tabs of its own about anything.
- **The studio commits to nothing.** What is drawn in a round reaches the frames only once it is ruled.

- **No build, no server.** A desk is plain files: open index.html from disk. The default uses pinned CDN references. Use `--plain` for local HTML and CSS only.

`skills/desk-assemble/starter/` is a complete desk to start from. `desk.schema.json` describes its list of tabs, and `tab.schema.json` what each skill declares about its tab.

## Development

```bash
bun run check
bun run test
```

The tests read the skills themselves: every skill names itself as its folder, refers only to skills that exist, ships the files it tells its reader to start from, declares its tab, and agrees with the others about how a desk is found. They also read the starter desk's list of tabs and check that its pages carry the words their skills declare.

## License

LGPL-3.0
