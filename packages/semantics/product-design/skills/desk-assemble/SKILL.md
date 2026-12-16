---
name: desk-assemble
description: Set up and keep a product's desk, a folder of plain HTML pages with one tab per subject (journeys, domain model, frames, studio, or anything the product needs), whose text is what the product's people and agents read back as its memory; also runs as a guided tutorial on a worked example
---

# Assemble Desk

For a repository of desks, use `desk-context` to create the collection or add a numbered topic. Keep each desk independent.

Give a product's design one place: a desk. A desk is a folder of plain HTML pages, one
per tab, behind a line of tabs in a fixed order. Any agent or person can write a page,
and any subject can have a tab.

**The desk is the product's memory.** Its text is written for the people who own the
product, and it is also what the next agent reads before it works. So every tab says
what it is for, how far it is and who fills it, even when it is still empty; Info
holds every ruling with an identifier; and a tab is never left saying more than is
true.

**A tab never depends on the desk.** Each page opens alone, from disk, and still reads
right. Each skill that fills a tab also works with no desk at all, and writes its page
wherever the operator says.

In a fresh session, orient first:

```bash
pragma capabilities
```

The design-system graph holds no desks. This skill reads and writes files. Where the
`pragma` command is installed, `pragma create desk <folder>` writes what step 3 below
writes; without it, copy the starter. Either way nothing is built and nothing is served:
a desk is plain files opened from disk.

## Optional desk components

For a new or existing desk, look for a loaded runtime, a shared asset directory
or a project dependency. Resolve `@canonical/lit-desk/desk.css` from the
authoring project to detect installed and linked packages. Reuse an available
component automatically unless the author prefers plain HTML.

If missing, offer to install `@canonical/lit-desk` once for the desk. Name the
feature and the project that would change. For example, “Install
`@canonical/lit-desk` here to add an interactive chart beside the plan table?”
Wait for consent before installing. On refusal or failure, continue with the
HTML fallback. Keep the same fallback when components are enabled.

Use the project's package manager, for example `npm install @canonical/lit-desk`
or `bun add @canonical/lit-desk`. In a bundled project, import only the element
you need, for example `import "@canonical/lit-desk/PlanChart"`. Keep the page's
existing data and navigation. No new scaffold is needed.

For a collection of plain pages, serve the installed package's `dist/desk.js`,
`dist/desk.css` and `dist/NOTICE.txt` from one shared location. Use the existing
asset pipeline if available and keep generated files out of Git.
For a new, self-contained offline desk, `pragma create desk my-desk --with-components`
copies those files into its own vendor directory. Keep the plain nav and main.

```html
<link rel="stylesheet" href="vendor/desk.css">
<script defer src="vendor/desk.js"></script>
```

The tabs are the default menu. For a custom page tree set navigationItems in
window.desk, using label, key, url and nested items. URLs resolve from desk.js.
Root links with children drill down. Deeper branches expand. Override mode with
"tree" or "drill". Use presentation "ids", "groups" or "both" for numeric keys
or presentational headings. The default is "plain". Supply entries for all pages
when overriding the menu. Use unique URLs or keys for persistence.

Keep prose on eight tracks at most. Use .desk-wide for diagrams and .desk-cards
for collections. Keep the title and metadata inside the page header. Use the
existing CSS variables or override Pragma tokens locally. No global stylesheet
is needed.

## Working mode: assistant to a design authority

Most of the time this skill runs with an operator: a designer, an engineer or a product
lead who owns the design. They are the authority. You are the assistant whose job is to
make them successful:

- Say which step comes next and why.
- Do the legwork yourself. Write the list of tabs, the heads and Info.
- Bring each decision as a recommendation plus a question, never as a fait accompli.
  Which tabs exist, and what is ruled, is the operator's call.

Full autonomy is the exception. Run the whole flow alone only when explicitly asked to.
Then the final report lists each judgment call.

Decision gates — pause at each and resolve it WITH the operator:

1. Create or update, whenever the signs leave any doubt.
2. Where the desk lives.
3. Which tabs it starts with, and where a tab no skill makes goes in the order.
4. Any ruling written into Info: the operator's words, never yours.
5. Anything that would be archived.

## When to Use

- A product is starting, and its design will be worked on by more than one session or
  person
- Pages about a product exist in several places, and readers need one way in
- A skill found a desk and asks for its tab, or a product needs a tab no skill makes
- An agent arrives on a product and needs to know what is decided before it works

## When NOT to Use

- Filling a tab's content — use that tab's skill: `desk-map-journeys`, `desk-model-domains`,
  `desk-model-settings`, `desk-map-blocks`, `desk-draw-frames`, `desk-run-studio`, `desk-animate-frames`,
  `desk-design-signage`, `desk-plan-ladder`
- A single page with no siblings — it stands alone, and needs no desk
- Building the application itself — the desk describes a product, it is not one

## Opening move: ask, or offer the tutorial

Unless the first message already names the work, ask for the starting point as a
suggestion carrying an example, not as a form to fill in:

> To get started, tell me which product this desk is for, where it should live, and
> what you want tabs for. Something like "the adoption tracker, in `docs/desk/`, with
> journeys, a domain model, a studio, and a tab for our release notes".

If the message already carries the starting point, say what you took it to be, and go.

Offer the tutorial in the same breath:

> Or if you'd rather see the flow first, I can run it as a tutorial on a worked
> example: the adoption tracker's desk, with three tabs.

Tutorial mode runs the same steps on the worked example at the end of this skill, with
the reasoning at each gate spelled out. It writes nothing unless the operator asks to
keep what was built.

## Read the situation: new or existing, create or update

Work out two things before step 1, and say what you took them to be in one line.

- **Is there a desk already?** A desk exists where a file named `desk.js` sets
  `window.desk` with a `tabs` list. Look in the folder you were pointed at, then in the
  folders the repository keeps design pages in. Every skill detects a desk by this
  file, so its name is not negotiable.
- **Create or update.** Update when `desk.js` exists. Create when it does not.

**When in doubt about create or update, ask. Never guess.** Two desks in one repository
is doubt. Ask in one plain line with two options.

**On an existing desk, read before you write.** Read the list in `desk.js`, then Info,
then the head of every tab you will touch. Every head states the tab's state, so
`grep -o 'data-desk-state="[a-z]*"' *.html` gives the whole desk's state in one line
each. That is what the desk already knows.

## Every step is narrated: outcome, path, conclusion

Open every step by telling the operator what it is FOR and how you will get there.
Close it with what it established and what that means for the next step. One sentence
each is enough. The operator can only steer a step they saw coming.

## Asked about the skill: methodology and outcomes first

Asked what this skill does, give the method and the outcome before the list of steps:

> It gives a product's design one place that people and agents both read. Each subject
> gets a tab, made by its own skill or written by hand, and every tab says what it is
> for and how far it is, even while empty. Info keeps what is ruled, with names you can
> cite. You end with a folder of plain pages that opens from disk, that any agent can
> add to, and that tells the next one where things stand.

## The output

One folder:

```text
desk.js          the desk: its name and its tabs in order, and what draws the line of tabs
desk.css         the few styles every page shares, on one grid
favicon.svg      the desk's icon: one drawing that says what the product or topic is
README.md        what the desk is, for whoever finds the folder
index.html       Info, always the first tab
journeys.html    one page per tab
…
archive/         pages that were replaced, kept and still linked
```

`starter/`, in this skill's folder (the `sourcePath` that
`pragma skill lookup desk-assemble --format json` reports), is a complete desk with
three tabs. Start from it, and draw its `favicon.svg` again: the starter's says
"adoption tracker", not your product.

### One file per tab

Each tab is its own page, so each skill and each person writes only its own file, and
two agents never edit the same page at once. A page's sections carry `id`s, so
`frames.html#list-rest` reaches one part of one tab. There is no other routing.

The pages link `desk.css` and load `desk.js` beside them, so the desk opens from disk
with a double-click and publishes as plain files. **There is no build and no server.**
A page opened from disk cannot fetch a JSON file, but it can load a script, so the list
of tabs lives in `desk.js` and every page draws its line of tabs from it. A page that
carries data of its own keeps it in a data block (`<script type="application/json">`)
in the page itself.

### The icon

Every desk has an icon, `favicon.svg`, beside `desk.js`. A person who works on several
products has several desks open, and the icon is how each one's tabs are told apart in
the browser. `desk.js` gives it to every page, so no page links it itself; a page that
needs another icon names its own with a `<link rel="icon">`.

**The icon shows the product or the topic, very clearly.** Draw the thing the desk is
about, the way its people would recognise it: four bars filled to different lengths
for a tracker of four apps, a folded page for a documentation site. A letter in a
square, a generic gear or the design system's own mark say nothing about this desk, and
are not an icon for it.

- It is an SVG file, written by hand, with a square `viewBox` (`0 0 32 32`) and a
  `<title>` naming the product. No raster image inside it, no font, no script, and
  nothing fetched from elsewhere.
- It reads at 16 pixels: two or three plain shapes, no thin lines, and no words.
- It reads on a light and on a dark tab strip. Give its colours in a `<style>` with a
  `@media (prefers-color-scheme: dark)` block.
- `pragma create desk` does not draw it, because it cannot know the product. Until the
  file exists the pages show the browser's blank icon; draw it in step 3.

The icon is a design decision like any other: say in one sentence what you will draw
and why it means this product, draw it, and show it to the operator.

### The list of tabs

`desk.js` starts with the desk itself. Between `window.desk =` and the closing `};` it
is plain JSON, so a tool or an agent can read it as data:

```js
window.desk = {
  "name": "Adoption tracker",
  "tabs": [
    { "id": "info", "title": "Info", "file": "index.html", "kind": "desk" },
    { "id": "journeys", "title": "Journeys", "file": "journeys.html",
      "kind": "shared", "skill": "desk-map-journeys" },
    { "id": "release-notes", "title": "Release notes",
      "file": "release-notes.html", "kind": "product" }
  ],
  "archive": [
    { "title": "First signage", "file": "archive/first-signage.html",
      "replacedBy": "signage" }
  ]
};
```

The rest of `desk.js` draws the line of tabs into the page's
`<nav class="desk-nav" data-desk-nav>`, with the theme switch at its end. Never edit
that part for one desk; change the list.

- **The order of `tabs` is the order of the tabs.** A reader of the file sees what a
  reader of the page sees.
- `kind` says what sort of tab it is, and all kinds are equal on the desk:
  - `desk`: Info, kept by this skill.
  - `shared`: a subject every product can have, filled by a skill (journeys, domain
    model, frames).
  - `method`: a way of working any product can use, filled by a skill (studio, motion,
    signage).
  - `product`: a subject of this product alone, written by hand, with no skill behind
    it.
- `skill` names the skill that fills the tab. A product's own tab has none.
- `archive` holds replaced pages. Nothing is deleted from a desk; it is archived, and
  Info links to it.

`desk.schema.json`, in this skill's folder, is the list as a JSON schema.

### Where a new tab goes

Each skill that fills a tab declares it in `tab.json` beside its `SKILL.md`: its id,
title, file, kind, a `rank`, its purpose, what it is filled from, and what it says
while empty. `tab.schema.json`, in this skill's folder, is that file's schema.

| Rank | Tab | Skill |
|---|---|---|
| 10 | Info | this skill |
| 20 | Journeys | `desk-map-journeys` |
| 30 | Domain model | `desk-model-domains` |
| 35 | Settings | `desk-model-settings` |
| 38 | Blocks | `desk-map-blocks` |
| 40 | Frames | `desk-draw-frames` |
| 50 | Motion | `desk-animate-frames` |
| 60 | Signage | `desk-design-signage` |
| 80 | Ladder | `desk-plan-ladder` |
| 90 | Studio | `desk-run-studio` |

A new tab lands by its rank. Info is always first. Studio is last, because it is where
things are still open. A product's own tab has no rank: ask the operator where it goes.
After that, the order of `tabs` rules.

### The head every tab opens with

```html
<header data-desk-tab="journeys" data-desk-state="empty" data-desk-skill="desk-map-journeys">
  <h1>Journeys</h1>
  <p class="desk-purpose">Who uses the product, what each of them needs …</p>
  <p class="desk-filled"><span class="desk-state">empty</span>
    Filled by <code>desk-map-journeys</code>, from what the owner knows of …</p>
</header>
```

- `data-desk-tab` is the tab's `id` in the list.
- `data-desk-state` is how far the tab is: `empty`, nothing yet; `draft`, content that
  is not settled; `settled`, content the owner has ruled on.
- `data-desk-skill` names the skill that fills it, when one does.
- The purpose says what the tab is for, in a reader's words. For a skill's tab it is
  the `purpose` of its `tab.json`, word for word.

**An empty tab still explains itself.** Under its head it says what will fill it and
when, in a `desk-empty` block, from `tab.json`'s `empty`:

```html
<section class="desk-empty">
  <strong>No journeys yet.</strong>
  <span>The first ones arrive when desk-map-journeys runs with the owner. …</span>
</section>
```

An empty tab is not a placeholder to hide. It tells a reader what the desk will hold,
and tells the next agent what is missing and who makes it.

### Info: decisions and open questions

Info is short. It says what the product is in a sentence, who decides, what is decided
and what is open, and links the archive. A decision and an open question each have an
identifier that never changes and is never reused: the product's initials and a number
for decisions (`AT.1`), and a second prefix for questions (`AQ.1`).

```html
<dl class="desk-decisions">
  <dt id="AT.1">AT.1</dt>
  <dd data-desk-status="accepted">The stewards are the first readers.</dd>
  <dt id="AT.2">AT.2</dt>
  <dd data-desk-status="proposed">An app is stalled after four weeks …</dd>
</dl>
<dl class="desk-questions">
  <dt id="AQ.1">AQ.1</dt>
  <dd data-desk-status="open">Whether a stalled app is shown to everyone …</dd>
</dl>
```

The statuses are the ones decision records use:

- A decision is `proposed` (written down to be discussed; nothing rests on it),
  `accepted` (the owner ruled it; this is what is built) or `deprecated` (no longer
  holds). A deprecated decision keeps its place and names what replaced it. A change is
  a new decision, never an old one edited into its opposite.
- An open question is `open` or `resolved`. A resolved question shrinks to one line
  naming the decision that settled it.

Any skill that settles something adds it here as well as on its own tab, and cites it by
its identifier and in words.

### Decisions kept elsewhere

Where the product's decisions are already kept as Markdown records, such as a context
topic's `decisions/` files, Info does not copy them: it links to them, and its decisions
list holds only what has no record yet. A desk cannot read Markdown when it is opened
from disk, and it has no build to read it beforehand.

### In a folder of numbered records

A desk is the same folder wherever it is made. Where it sits among numbered records,
such as a context topic's exhibits, name its folder the way they are numbered when you
create it (`pragma create desk exhibits/03.desk`). Its `README.md` carries a `title`, so
it reads as one more exhibit.

## The five steps

### 1. Settle where it lives and what it starts with

Recommend the folder the product's design pages are already in. List the tabs to
start with: Info, the skills' tabs the operator wants, and any subject of the product's
own. Recommend starting every skill's tab the product will need, empty: an empty tab
that explains itself is already useful to the next reader.

Outcome gate: **the operator has named the folder and the first tabs.**

### 2. Place the tabs

Order the skills' tabs by their ranks. For each of the product's own tabs, propose a
place and ask:

> `release-notes` is not a tab a skill makes. Stewards read it first, so I would put it
> straight after Info. Agreed?

Outcome gate: **every tab has a place the operator agreed to.**

### 3. Write the desk

Run `pragma create desk <folder>` where it is installed, or copy the starter. Set the
name and the tabs in `desk.js`. Write each page: the `<nav data-desk-nav>` and the
script after it, the head, and either the content that already exists or the empty
block. For a skill's tab, take its head and empty block from that skill's `tab.json`.
Write Info: the product in a sentence, who decides, and the decisions and open questions the operator gives
you, each with its identifier and state. Draw `favicon.svg` for this product or topic,
as "The icon" above says.

Outcome gate: **every tab in the list has a page, every page's head names its tab, and
the desk has an icon the operator recognises the product in.**

### 4. Bring existing pages in

A page that exists already becomes a tab: give it the markers and a head, and set its
state honestly. Content that is not ruled is `draft`. A page that cannot be read alone
from disk goes back to its skill first.

Outcome gate: **every existing page is a tab with a true state, or the operator chose
to leave it out.**

### 5. Check and hand on

Open the desk from disk. Go through every tab in both themes and at a phone's width.
Follow a link to one section (`frames.html#list-rest`). Look at the icon in the browser's
tab, at its real size, in a light and a dark browser. Then tell the operator, from
the heads' states, which tabs are empty and which skill fills each one next.

Outcome gate: **every tab reads in both themes, a link to a section lands on it, the
icon reads in the browser's tab, and the operator knows what to fill next.**

## Running as an update

- **A skill adds its tab.** It finds `desk.js`, adds its tab to the list by rank with
  the head and empty block from its `tab.json` if the tab is new, writes its page, and
  sets the state.
- **A product's own tab is added.** Ask where it goes; add it to the list; give its
  page a head.
- **Something is ruled.** Add it to Info with the next identifier and the operator's
  words, as `accepted`. Never rewrite a decision's meaning in place: a change is a new
  decision, and the old one becomes `deprecated`, naming it.
- **A page is replaced.** Move it under `archive/`, add it to `archive` with
  `replacedBy`, and link it from Info.
- **The order changes.** Only on the operator's word.
- **The desk has no icon, or the product changed.** Draw `favicon.svg`, or draw it
  again, and show it to the operator.

**Say what else may now be out of date.** A ruling on one tab often changes what
another should say. Name those tabs; do not rewrite them yourself.

## Response format

```markdown
Situation: <no desk | desk found at …>, <create | update>
Desk state: <each tab and its head's state, one line per tab>

- [ ] 1. Folder: <path>; first tabs: …
- [ ] 2. Order agreed: …
- [ ] 3. Desk written; every tab in the list has a page and a head; icon drawn: <what it shows>
- [ ] 4. Existing pages brought in: …; left out: …
- [ ] 5. Checked: every tab, both themes, phone width, a link to a section, the icon in the browser's tab

Empty tabs and who fills them: …
Rulings added: <ids>
Judgment calls made without the operator: …
```

## Worked example: the adoption tracker

An application that shows how far four apps have moved to a new design system. Nothing
is drawn yet; the owner knows the stewards are the first readers.

What the tutorial should bring out:

- **Step 1.** The owner only asked for journeys. The desk was started with Journeys,
  Domain model, Frames and Studio, all empty and each saying what fills it, because the
  next agent reads the empty tabs to know what is missing.
- **Step 2.** Release notes is a tab of this product alone. The operator placed it
  straight after Info, because stewards read it first.
- **Step 3.** The icon is four bars, each filled as far as one app has moved: the
  tracker's own picture, readable at 16 pixels, where a letter "A" would have said
  nothing. The owner's first remark, "stewards come first", became AT.1, accepted.
  A remark of the agent's own about what "stalled" means went in as AT.2, proposed. Who
  sees a stalled app had no answer yet, so it went in as an open question, AQ.1.
- **Running as an update.** When `desk-map-journeys` ran, it found `desk.js`, filled
  Journeys and set its head to `draft`. The next session read that head and knew,
  without anyone writing a note.

## Related skills

- `desk-map-journeys` and `desk-model-domains` — the first two tabs, and what every later one is
  judged against
- `desk-draw-frames`, `desk-run-studio`, `desk-animate-frames` and `desk-design-signage` — the tabs of the
  design itself; each adds its own tab when it finds `desk.js`
- `desk-model-settings`, `desk-map-blocks` and `desk-plan-ladder` — the settings, the blocks the
  views need, and the ladder the product is built by

## Support

If this skill leads somewhere broken — a command that errors, guidance that
contradicts what the live system answers, a gap the flow cannot cover — you are not
stuck:

- Raise an issue in the pragma-core repo: https://github.com/canonical/pragma-core/issues —
  include the skill name, what was run, and expected vs. actual outcome.
- Or contact the design-system team owners directly through your organization's
  professional messaging channels for assistance.
