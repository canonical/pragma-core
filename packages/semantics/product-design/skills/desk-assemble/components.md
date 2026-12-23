# Delivery and components

Inspect the page head, the beginning of main, local imports, shared runtime
and package manifest. A custom element name alone does not establish that its
implementation loads. Check `customElements.get("desk-plan-chart")` in a
running page when possible. A linked workspace and a local install both count.

| Existing choice | How to extend it |
| --- | --- |
| Native HTML or `--plain` | Keep native links, tables and figures. A prior plain choice stands. |
| Default pinned CDN | Reuse the pinned version and disclose the network dependency. |
| `--local` | Reuse the nearest installation. For a new desk offer to run `npm install --prefix notes`. For a generated collection use its shared `desks` folder. Keep the lockfile. |
| Custom implementation | Keep what works. Explain any concrete gain before proposing replacement. |

When the author wants a visualisation, use the suitable component if available.
If only the reading controls are loaded, use `dist/desk.js` in place of
`dist/reading.js` at the same pin for that page. The full script includes the
controls. Avoid loading both. A local `desk.js` that declares the navigation is
a separate author-owned file. Keep it. For a collection using staged assets,
follow its staging instructions.

Both scripts register `desk-code-snippet`. It colours source code and loads
the grammar of a language the first time a page uses it. The pinned CDN serves
the grammars. For a copied script, copy the package's `dist/languages` folder
beside it. Without the folder the code stays readable and plain.

If the dependency is missing, offer to install `@canonical/lit-desk` once or
use the pinned CDN, explaining the size, network or maintenance trade-off.
Get consent for new dependencies. Continue with readable HTML if declined.
Use the package version's documented exports. A release URL in an example is
not proof that an asset is available.

## Connect explicitly

The generator emits the actual menu, toolbar and main in HTML. Its scripts
register elements and assign their inputs. Keep links in the menu's light DOM.
Supply data to a named component directly. Avoid a page-wide script that infers
structure from headings or rewrites the document.

For large inline studios, deferred scripts can wait on megabytes of markup.
If that delay matters, place the ordered local classic scripts after the menu,
toolbar and opening main tag, before the drawings. Register the elements,
load any shared collection binding and then the desk declaration. Test on a
cold load. Use this selectively because synchronous downloads can delay content.
Keep file URLs usable without fetch or a build.

## Choose a view

| Useful question | Element | Authoring guidance |
| --- | --- | --- |
| Who shares a sequence of jobs? | `desk-journey-map` | `desk-map-journeys` |
| Which verbs apply to each entity? | `desk-grammar-table` | `desk-model-language` |
| How do layers or messages relate? | `desk-layer-stack`, `desk-request-stack` | `desk-model-domains` |
| What changes between states? | `desk-gallery`, `desk-frame`, `desk-motion-frame` | `desk-draw-frames` |
| What depends on this work? | `desk-plan-chart` | `desk-plan-ladder` |
| What does one unit of work promise, and is that version approved? | `desk-implementation-card` (experimental) | `desk-plan-ladder` |

Open the page without network and again with the runtime available. Check the
active item, breadcrumbs, restored expansion, focus, theme and links. At phone
width and with the menu open, check that paragraphs and whole sections remain
readable without nested vertical scrolling. Scroll to the bottom. A screenshot
of the top alone can miss collapsed rows. Keep readable dates, captions and
links in the document even when controls are unavailable.
