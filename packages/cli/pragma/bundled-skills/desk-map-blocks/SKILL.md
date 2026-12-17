---
name: desk-map-blocks
description: Map a product's views to the blocks of the design system, read through its ontology, deciding per block whether to reuse, extend, borrow, propose or keep it in the application; also runs as a guided tutorial on a worked example
---

# Map Blocks

Keep the existing delivery mode. In a collection follow `desk-context` and link new plans from All plans.
For visualisations replace `dist/reading.js` with `dist/desk.js` at the same pin or local path. Load one bundle. Preserve HTML fallback content.

List the layouts, patterns and components a product's views need, and map each to the
design system. This is where a product starts connecting with Pragma: every row is read
against the design-system graph, and every row ends in a verdict with its reason.

The input is the views and layouts of `desk-model-domains`, and the frames of
`desk-draw-frames` when they exist. The output is one inventory: what the product needs,
what it reuses, what it adds of its own, and why.

**Be pragmatic. Reuse is a means, not a score.** A block from the design system is taken
when it fits the need, and only then. A part kept in the application is a sound verdict,
not a failure, and the application never waits on the design system. What this skill is
strict about is the reading: a block is judged by what the graph says about it, its
class, its tier, its stage, its guidance, its modifiers and properties, never by its name
alone.

In a fresh session, orient first:

```bash
pragma capabilities
```

## Working mode: assistant to a design authority

Most of the time this skill runs with an operator: a designer, an engineer or a product
lead who knows the product. They are the authority. You are the assistant whose job is
to make them successful:

- Say which step comes next and why.
- Do the legwork yourself. Read the views, look every candidate up, read its guidance,
  check its implementation, draft the verdicts.
- Bring each decision as a recommendation plus a question, never as a fait accompli.
  Ask about one concrete row at a time, and say what each verdict would mean for the
  product and for the design system.

Full autonomy is the exception. Run the whole flow alone only when explicitly asked to.
Then no gate can be passed: run to the end, record every gate decision as a guess, leave
every row `not reviewed`, and list each judgment call in the final report.

Decision gates. Pause at each and resolve it WITH the operator:

1. Create or update, whenever the signs leave any doubt.
2. The product's tier: which tier its own blocks would live in, if any.
3. Each row whose verdict is not "reuse as it is".
4. Each proposal to the design system, before it is written up.
5. Anything moved out of blocks into data.

## When to Use

- The views of a product are named, and what they are made of has to be decided
- An existing application's components need sorting: what the design system already
  has, what is the product's own, and what is neither
- A product wants to start using Pragma and needs to know where it stands
- An earlier inventory needs updating after new views, new frames, or a change in the
  design system

## When NOT to Use

- No views yet: use `desk-model-domains` first
- Specifying one new block in full: use `specify-component` or `specify-pattern`, which
  this skill hands its proposals to
- Swapping an application's code to design-system components: that is adoption work,
  and it comes after the inventory says what to swap
- Auditing the design system itself: this skill reads the design system for one product,
  it does not judge the catalogue

## Opening move: ask, or offer the tutorial

Unless the first message already names the work, ask for the starting point as a
suggestion carrying an example, not as a form to fill in:

> To get started, point me at the product's views: the Domain model tab of its desk, a
> views table, or the application's code. If the views are not named yet, we start with
> `desk-model-domains`.

If the message already carries the starting point, say what you took it to be, and go.

Offer the tutorial in the same breath:

> Or if you'd rather see the flow first, I can run it as a tutorial on a worked example:
> a tracker that measures design-system adoption across four apps.

Tutorial mode runs the same steps on the worked example at the end of this skill, with
the reasoning at each gate spelled out. It publishes and writes nothing unless the
operator asks to keep what was built.

## Read the situation: new or existing, create or update

Work out two things from context before step 1, and say what you took them to be in one
line.

- **New or existing application.** Existing when there is application code where you
  are running, or the operator names an application or a repository. An existing
  application adds a column to every row: what the part is made from today.
- **Create or update.** Update when an inventory already exists.

**When in doubt about create or update, ask in one plain line with two options. Never
guess, and never change an earlier inventory on a guess.**

**Is there a desk?** One exists where `desk.js` declares `navigationItems` or a plain desk links its pages in native navigation. If so, read its Info tab and the head of this tab first: they say what is
ruled and how far the tab is. Read the Domain model, Frames and Signage tabs too: the
views come from the first, the parts from the second, and the third may rule a block out
(a sign the block cannot carry, a box the signage forbids). The page is the desk's
`blocks` tab: if it is new, add it to navigationItems or the plain navigation and start its page from this
skill's `tab.json`; write the page under its head, set the head's state, and add what the
owner rules to Info. Nothing needs building. If there is no desk, the page stands alone,
as it always can.

## Every step is narrated: outcome, path, conclusion

Open every step by telling the operator what it is FOR and how you will get there. Close
it with what it established and what that means for the next step. One sentence each is
enough. The operator can only steer a step they saw coming.

Do:

> **Step 5, the verdicts.** The outcome is one verdict per row, with its reason. I read
> each candidate's guidance, stage and implementation against the need, and I bring you
> every row that is not a plain reuse.
>
> …
>
> So: 14 rows reuse a block as it is, 4 take a modifier, 3 stay in the application, and
> 2 are proposals. The proposals go to step 6.

Don't:

> Step 5: Mapped 23 blocks. 61% reuse.

## Asked about the skill: methodology and outcomes first

Asked what this skill does, give the method and the outcome before the list of steps:

> It lists what a product's views are made of, and reads each part against the design
> system's graph: what kind of block it is, which tier has one, how far that block is,
> and whether its guidance fits. Each part ends with a verdict and a reason. You end
> holding an inventory that says what to reuse, what to build, and what to propose.

## The ontology, read thoroughly

Everything this skill decides rests on the design system's ontology, under the `ds:`
prefix. Read it live before the first lookup, never from memory:

```bash
pragma ontology list                     # the vocabularies and their prefixes
pragma ontology lookup ds --detail detailed
pragma block sample                      # real block records, to see their shape
pragma tier list
```

What follows is how the classes and properties are used here. The graph answers what
exists; this section says how to read it.

### The classes a row can take

Every row is one of the subclasses of `ds:UIBlock`. Choose by what the part does, not by
its size:

| Class | A row of this class |
|---|---|
| `ds:Layout` | The frame of a view: named regions and how they scroll. Holds no content of its own |
| `ds:Pattern` | Several blocks arranged to answer one recurring need, such as listing everything of a kind |
| `ds:Component` | One self-contained piece, usable on its own |
| `ds:Subcomponent` | A part that only makes sense inside its parent (`ds:parentComponent`); `ds:standalone` says when one may stand alone |
| `ds:Group` | A family of blocks documented together |

`ds:Modifier` and `ds:ModifierFamily` are not rows. They are how a block varies (size,
importance, density), and they are often the answer to "the block almost fits".

When a part could be argued into two classes, say so in the row, choose one, and list it
under what is least sure. A layout or a pattern, a component or a subcomponent: these
are real questions, and the operator rules them.

### What a block carries

Read these on every candidate, through `pragma block lookup --tier all <name>`:

| Property | What it tells this skill |
|---|---|
| `ds:name` | The display name. **Not unique**: several tiers can carry one name, as different blocks, even of different classes |
| `ds:tier` | Where the block lives, which decides who may use it (below) |
| `ds:summary`, `ds:usage`, `ds:guidelines` | Whether it fits. A name match is a candidate; only the usage and guidelines make it a fit |
| `ds:documentationStage` | How far the block is: a `ds:Tag` such as `needs:triage`, `needs:design`, `needs:core_documentation`, `docs:complete`, or `triaged:rejected` |
| `ds:hasModifierFamily` | The ways it may vary. A need covered by a modifier is a reuse, not a new block |
| `ds:hasProperty` | Its props (`ds:Property`: `ds:propertyType`, `ds:optional`, `ds:defaultValue`, `ds:constraints`). A need covered by a prop is a reuse |
| `ds:hasSubcomponent` | Its parts, each a `ds:Subcomponent` |
| `ds:variantOf`, `ds:hasVariant` | A named variant of another block |
| `ds:inheritsFrom`, `ds:specializedBy` | A block built on another, such as an icon button on a button |
| `ds:anatomyDsl`, `ds:anatomyClassic` | Its anatomy, to compare with the part's own |
| `ds:hasTokenBinding` | The tokens it consumes, to check against the signage |
| `ds:changeLog` | Why it is the way it is; read it before arguing with a block |

A layout carries more: `ds:grid` and `ds:gridAreas` (its regions), `ds:domain` (the
category of content it organises, in the graph's own words) and `ds:targetDevices`.
Compare a view's regions with them before calling a layout a fit.

### Tags: the stage of a block

Tags (`ds:Tag`, each in a `ds:TagCategory`) say how far a block is and what was decided
about it. List them live:

```bash
pragma graph query "SELECT ?category ?tag ?when WHERE { ?t a ds:Tag ; ds:name ?tag ; ds:category ?c . ?c ds:name ?category . OPTIONAL { ?t ds:whenToApply ?when } } ORDER BY ?category ?tag"
```

Read the stage into the verdict:

- **`triaged:rejected`**: the design system decided against this block. Do not reuse
  it, and do not propose it again without new evidence. Say so in the row.
- **`needs:triage`, `needs:design`, `triaged:backlog`**: the block is a name with a
  promise. Reusing it means adopting something unproven; say "unproven" in the row.
- **`needs:core_documentation`, `needs:full_documentation`**: it exists and is usable,
  with gaps in its guidance. Read what there is.
- **`docs:complete`**: reviewed and accepted.
- **Channels (`edge`, `beta`, `candidate`, `stable`)** and the implementation tags say
  how safe it is to depend on.

### Tiers: who may use what

A block's tier decides who may use it. `pragma tier list` gives the tiers. They form a
tree read from the name: `global` above all, `apps` under it for applications, and
`apps_<product>` under `apps` for one product. `documentation` and `sites` are separate
branches. A read scoped to a tier answers that tier and its ancestors.

For a product in `apps_<product>`, the order of preference is:

1. **The product's own tier and its ancestors** (`apps_<product>`, `apps`, `global`).
   These are the product's to use.
2. **A sibling tier** (another product's `apps_<other>`). Usable, labelled "borrowed
   from `<tier>`", and listed as a candidate to move to a shared tier.
3. **Another branch** (`documentation`, `sites`). Only for a part that truly is that
   kind of thing, and labelled as borrowed.

A product with no tier of its own yet is common. Then its own blocks have nowhere ruled
to live: write "tier to be ruled" in those rows and bring it to gate 2. Creating a tier is
the design system's decision, not this skill's.

### Implementations: can the product use it today

A block in the graph is a specification. Whether the product can import it is a separate
question, answered by the implementation tools, not by a join of your own:

```bash
pragma implementation libraries                  # the libraries, their platform, tier and version
pragma implementation list --search <name>       # which library implements a block, and its source
```

Record, per reused block, the library and platform that implement it, or "no
implementation for <platform>". A block with no implementation in the product's framework
is still the right design answer; the row says the product builds it to the block's
specification until the design system ships it.

### Reading a lookup without being fooled

- **A name fans out across tiers.** `pragma block lookup --tier all <name>` answers one
  full writeup per tier that carries the name, each under its own heading with its own
  `- Tier:` line. Read every one. The same name can be a component in one tier and a
  rejected pattern in another. Without `--tier`, a lookup reads only the top-level
  tiers, and a sibling product's block stays hidden.
- **Address one block by its IRI** once you know which: `pragma graph inspect <IRI>`
  prints everything recorded about it.
- **Scope to the product's tier** to see what it may use: `pragma block list --tier
  apps_<product>`. Use `--tier all` to see everything, including siblings.
- **A lookup that prints only a tier is not an error**: that block is a name with no
  guidance yet. Treat it as unproven.
- **If a read answers `STORE_UNAVAILABLE`**, run `pragma sources update` in that folder
  first.

> The covered set is whatever the graph answers today. Query it live. Never copy its
> output into documentation, PRs, or this skill.

Queries this skill uses, beyond the lookups:

```bash
# Every block, with its class, tier and stage
pragma graph query "SELECT ?name ?class ?tier ?stage WHERE { ?b a ?class ; ds:name ?name ; ds:tier ?t . ?t ds:name ?tier . OPTIONAL { ?b ds:documentationStage ?s . ?s ds:name ?stage } FILTER(?class IN (ds:Layout, ds:Pattern, ds:Component, ds:Subcomponent, ds:Group)) } ORDER BY ?class ?name"

# Names that several blocks share, and where
pragma graph query "SELECT ?name (COUNT(DISTINCT ?b) AS ?blocks) (GROUP_CONCAT(DISTINCT ?tier; separator=', ') AS ?tiers) WHERE { ?b ds:name ?name ; ds:tier ?t . ?t ds:name ?tier } GROUP BY ?name HAVING (COUNT(DISTINCT ?b) > 1)"

# Layouts, with their regions and the content they organise
pragma graph query "SELECT ?name ?tier ?grid ?areas ?domain ?devices WHERE { ?l a ds:Layout ; ds:name ?name ; ds:tier ?t . ?t ds:name ?tier . OPTIONAL { ?l ds:grid ?grid } OPTIONAL { ?l ds:gridAreas ?areas } OPTIONAL { ?l ds:domain ?domain } OPTIONAL { ?l ds:targetDevices ?devices } }"

# Blocks built on others: variants, and specialisations
pragma graph query "SELECT ?name ?relation ?other WHERE { ?b ds:name ?name ; ?relation ?o . ?o ds:name ?other . VALUES ?relation { ds:variantOf ds:inheritsFrom } }"

# A component's parts
pragma graph query "SELECT ?part ?standalone WHERE { ?s a ds:Subcomponent ; ds:name ?part ; ds:parentComponent ?p . ?p ds:name '<Component>' . OPTIONAL { ?s ds:standalone ?standalone } }"
```

## The verdicts

Every row ends in one verdict. They are listed from the cheapest for the product to the
dearest, but the first that fits is taken, not the first on the list:

| Verdict | When | What the row records |
|---|---|---|
| **Reuse** | A block in the product's tier or an ancestor fits by its usage and guidelines | The block's IRI, its stage, its implementation |
| **Reuse with a modifier or a prop** | It fits once a modifier or a property is set | Which modifier or property, and its value |
| **Compose** | No block fits, but existing blocks arranged in the view answer it, and the arrangement is not recurring | The blocks used; nothing to propose |
| **Borrow** | A block in a sibling tier fits | "Borrowed from `<tier>`", and a note to move it to a shared tier |
| **Extend** | A block almost fits, and the gap is a variant (`ds:variantOf`) or a specialisation (`ds:inheritsFrom`) | The gap in one sentence, and who would own the variant |
| **Keep in the application** | The part is the product's own: used in one product, often in one view | Why it is the product's own; no proposal |
| **Propose** | The part recurs, and the design system has nothing that fits | The tier it would live in, and the handover to `specify-component` or `specify-pattern` |
| **Not a block** | The part is plain HTML, data, or a rule, not a piece of interface | What it becomes instead |

Rules that keep the balance:

- **A name match is a candidate, not a fit.** Read the usage and guidelines. When they
  exclude the case, the block is not reused, whatever its name.
- **Do not force a block onto a need.** A block bent out of its guidelines costs more
  than a small part of the product's own.
- **Do not create what a modifier covers.** Before any new block, check the candidate's
  modifier families and properties.
- **Propose only what recurs.** A part proposed to a shared tier needs a second product
  that would use it. A part proposed to the product's own tier needs a second view. Until
  then it is kept in the application, and the row says what would make it a proposal.
- **The signage can rule a block out.** When a desk's signage forbids what a block does
  (a box, a second text size, a colour used as a sign), the row says which rule, and the
  verdict moves down.
- **Not everything is a block.** One wrapper per kind of thing is usually data (a rule
  that picks how a kind is shown), not a block per kind. A heading is an HTML element.
  Say what the part becomes.
- **The application never waits.** A proposal is a suggestion to the design system. The
  product builds its part meanwhile, to the specification it proposes.

## The output

The inventory sits on the desk's `blocks` tab, or on a page of its own. With the
recommended form, its data is `blocks.json` beside the page, and the page embeds a copy
of it, the way the Journeys tab embeds `journeys.json`.

```json
{
  "product": "",
  "tier": { "name": "", "ruled": false },
  "made": { "date": "", "from": [""], "read": "what was read, and what was not" },
  "rows": [{
    "id": "",
    "class": "ds:Layout | ds:Pattern | ds:Component | ds:Subcomponent",
    "name": "",
    "need": "one sentence",
    "views": [""],
    "madeFrom": [""],
    "candidates": [{ "iri": "", "tier": "", "stage": "", "implementation": "" }],
    "verdict": "reuse | modifier | compose | borrow | extend | keep | propose | not-a-block",
    "reason": "",
    "status": "not reviewed"
  }],
  "data": [{ "what": "", "becomes": "" }],
  "leastSure": [""]
}
```

The page shows, in this order:

1. **How this list was made**: the date, what it was built from, which queries were run,
   and what was not read. A row classified from a name and a one-line description says
   so.
2. **The classes**: one line each for the classes the rows use, in this product's words.
3. **Totals**: rows per class, and per verdict.
4. **The rows**, grouped by class: layouts, then patterns, then components and their
   subcomponents.
5. **What becomes data, not blocks.**
6. **What is least sure.**

A view's layout is decided by `desk-model-domains`. This skill copies it into its layout
rows, checks it against `ds:grid` and `ds:gridAreas`, and sends a disagreement back to
that skill rather than changing the view.

Where the output is committed, that repository's rules and the `git` standards apply
(`pragma standard categories` lists the current set).

## The seven steps

### 1. Start from the views

Read the views, their layouts and their questions from the Domain model tab or the views
table. Read the frames when they exist: they show what each view is made of. For an
existing application, list its component folders too, with what each one renders.

If there are no views, stop and go to `desk-model-domains`. Do not invent views here.

Outcome gate: **the views are in hand, with their layouts; for an existing application,
its components are listed.**

### 2. The product's tier

Find where the product sits in the design system: `pragma tier list`, then
`pragma block list --tier apps_<product>` if it has a tier. Say which tiers the product
may use (its own and its ancestors), and which are siblings.

If the product has no tier, say so, and ask the operator where its own blocks would
live. "To be ruled" is an answer.

Outcome gate: **the product's tier is named, or recorded as to be ruled.**

### 3. Read the design system

Run the ontology lookups and the queries above, and read the tags. Read the whole list of
blocks the product may use, not only the names you expect to need. A block you did not
know about is the reason to read it.

Outcome gate: **the classes, tags and tiers are read live, and the list of blocks the
product may use is in hand.**

### 4. List the parts

Walk the views, one at a time. For each, write its layout, then the patterns in it, then
the components, then the subcomponents worth naming. Give each part its class, its need
in one sentence, and the views it appears in. A part in several views is one row.

For an existing application, write what each part is made from today. Several of today's
components often make one part; one component sometimes makes several.

Outcome gate: **every view's parts are rows; every row has a class, a need and its
views.**

### 5. The verdicts

For each row, look the candidates up: by name, by what the need is called in other
words, and by browsing the class in the product's tiers. Read each candidate in full:
tier, stage, usage, guidelines, modifiers, properties, subcomponents, variants,
implementation. Then give the verdict and its reason.

Bring every row that is not a plain reuse to the operator, one at a time. A reuse that
depends on an unproven block is brought too.

Outcome gate: **every row has a verdict and a reason; the operator has ruled on every row
that is not a plain reuse.**

### 6. Proposals

For each row with the verdict "propose", write a short proposal: its class, its purpose
in one sentence, the views and products that need it, its tier, the closest existing
block and why it does not fit. Its full specification is then written with
`specify-component` or `specify-pattern`. Never write into the design system's `data/`.

A proposal that is a variant or a specialisation of an existing block names that block
and the relation (`ds:variantOf` or `ds:inheritsFrom`).

Outcome gate: **the operator has seen every proposal; each is handed over or kept in the
application.**

### 7. Write the inventory

Write the page and its data. Read every outcome gate again against the rows. Fill "How
this list was made" and "What is least sure" honestly: what was guessed is said to be
guessed.

Outcome gate: **the inventory is written; every row is in exactly one class with one
verdict.**

## Running as an update

The inventory rests on the views and on the design system. Either can move.

**Start every update by finding what moved.** Run the queries again and compare: a block
that reached a new stage, a block that appeared in the product's tiers, a block
implemented in the product's framework, a block rejected. Compare the views too: a view
added, cut or changed. Tell the operator what you found before changing anything.

| What changed | What to do |
|---|---|
| A view was added | List its parts (step 4); most will already be rows |
| A view was cut | Look at each row only it used. Mark it deferred; nothing is removed silently |
| A block appeared that fits a "keep" or "propose" row | Bring the row back to the operator: reuse is now possible, not required |
| A reused block was rejected or changed | Bring the row back with what changed |
| A proposal was accepted into the design system | The row becomes a reuse, with the new block's IRI |
| A part now recurs in a second view or product | Its "keep" may become a "propose" |

A changed or new row is marked, with the date of the round.

## Response format

```markdown
Situation: <new | existing> application, <create | update>
Tier: <apps_product | to be ruled>; may use: <tiers>
Output: <form> at <place>

- [ ] 1. Views read: <n> views, <n> layouts (<n> components today)
- [ ] 2. Tier: <name | to be ruled>
- [ ] 3. Design system read: <n> blocks the product may use
- [ ] 4. Parts: <n> layouts, <n> patterns, <n> components, <n> subcomponents
- [ ] 5. Verdicts: <n> reuse, <n> modifier, <n> compose, <n> borrow, <n> extend, <n> keep, <n> propose, <n> not a block
- [ ] 6. Proposals: <n> handed to specify-component or specify-pattern
- [ ] 7. Written; least sure: …

On an update, what moved: …
Rows sent back to desk-model-domains: …
Judgment calls made without the operator: …
```

## Worked example: the adoption tracker

This continues the example of `desk-model-domains`: Apps, Components and Runs, with one
usages list shown pre-filtered in three places, and two views that found no layout in the
graph, a report and an explorer.

The design system below is described as the tutorial supposes it. In a real run, query
it: the lesson is the reading, not the answers.

**Step 2.** The tracker has no tier of its own. It may use `apps` and `global`. Its own
blocks are "tier to be ruled", and the operator rules that they stay in the application
until a second product wants one.

**Step 4 and 5, a few rows:**

| Row | Class | Verdict | Why |
|---|---|---|---|
| Apps list, components list, runs list | `ds:Layout` | Reuse, unproven | A list page layout in `apps` fits by name and regions; its stage is `needs:triage`, so the row says "unproven" |
| One app, one component, one run | `ds:Layout` | Reuse | A view layout in `apps` whose `ds:domain` is a view |
| Report | `ds:Layout` | Keep | Nothing fits; one view needs it. Proposed if a second view or product does |
| Usages list | `ds:Pattern` | Reuse | A data list pattern in `apps` answers "list, filter, sort, count" by its usage |
| A run's facts | `ds:Pattern` | Not a block | The lookup for a description list answers twice: a component in a sibling product's tier, and a pattern in `global` tagged `triaged:rejected`. The rejected one is not reused; the borrowed one is more than the need. A plain `<dl>` does the job |
| An app's status | `ds:Component` | Reuse with a modifier | A badge in `global`; its importance modifier carries pass or fail, so no new block |
| Usage bar | `ds:Component` | Keep | One view, one product. Not proposed |
| One card per app and per component | `ds:Component` | Not a block | Two wrappers for two kinds are one card and a rule that picks what it shows |

**What the tutorial should bring out:**

- **The fan-out.** The description list is the lesson: one name, two tiers, two classes,
  and one of them rejected. A name match was never a fit.
- **The modifier.** The status badge was nearly a new component, until its modifier
  families were read.
- **Keeping is a verdict.** The usage bar and the report stay in the application, with
  what would make them proposals. Nobody is blocked.
- **Data, not blocks.** A wrapper per kind looks like many components and is one rule.

## Related skills

- `desk-model-domains`: what comes first; its views and layouts are this skill's input
- `desk-draw-frames`: the frames show what each view is made of
- `desk-design-signage`: its rules can rule a block out
- `specify-component` and `specify-pattern`: where a proposal is specified in full
- `desk-assemble`: gives the page its tab when the product has a desk

## Support

If this skill leads somewhere broken (a command that errors, guidance that contradicts
what the live system answers, a gap the flow cannot cover) you are not stuck:

- Raise an issue in the pragma-core repo: https://github.com/canonical/pragma-core/issues,
  with the skill name, what was run, and expected vs. actual outcome.
- Or contact the design-system team owners directly through your organization's
  professional messaging channels for assistance.
