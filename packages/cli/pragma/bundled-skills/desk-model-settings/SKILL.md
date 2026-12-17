---
name: desk-model-settings
description: Decide a product's settings as one schema, each setting with who holds it, what it takes, its default and what it depends on, drawn from the journeys and the views; also runs as a guided tutorial on a worked example
---

# Model Settings

Keep the existing delivery mode. In a collection follow `desk-context` and link new plans from All plans.
For visualisations replace `dist/reading.js` with `dist/desk.js` at the same pin or local path. Load one bundle. Preserve HTML fallback content.

Decide what a product lets its people change, and write it down once: a settings schema.
Each setting says who holds it, what values it takes, what it starts as, what it needs
or excludes, and where it is shown. The schema is what the product's code, its settings
screens and its frames all read, so they cannot disagree.

**A setting is a decision deferred to someone.** Every setting is a place where the
design did not choose, and handed the choice to a reader, an owner or an administrator.
So each one must earn its place: name the journey where someone needs to choose, and the
person who chooses. A setting nobody can name a journey for is a decision the design
should take itself.

In a fresh session, orient first:

```bash
pragma capabilities
```

The design-system graph holds no settings. This skill reads the product's journeys and
views and writes a schema and a page.

## Working mode: assistant to a design authority

Most of the time this skill runs with an operator who owns the design. They are the
authority. You are the assistant whose job is to make them successful:

- Say which step comes next and why.
- Do the legwork yourself. Find the candidate settings in the journeys and the views,
  write the schema, check it.
- Bring each decision as a recommendation plus a question, never as a fait accompli.
  Whether a choice is a setting at all is a design decision.

Full autonomy is the exception. Run the whole flow alone only when explicitly asked to.
Then the final report lists each judgment call.

Decision gates — pause at each and resolve it WITH the operator:

1. Create or update, whenever the signs leave any doubt.
2. Every candidate that becomes a setting, and every one that does not.
3. Who holds each setting, when more than one holder could.
4. Any setting another one locks, falls back to, or starts from.

## When to Use

- The journeys show someone choosing how the product behaves for them or for others
- Settings exist in code or screens and nobody can list them all, or two lists disagree
- A view needs a control and nobody can say what it changes or who may change it

## When NOT to Use

- The journeys are not mapped — use `desk-map-journeys` first
- Drawing the settings screens — use `desk-draw-frames`, from this schema
- A question with several plausible answers about how settings should look or group —
  use `desk-run-studio`

## Opening move: ask, or offer the tutorial

Unless the first message already names the work, ask for the starting point as a
suggestion carrying an example, not as a form to fill in:

> To get started, tell me which product and where its journeys are, and any settings
> that already exist. Something like "the adoption tracker; journeys in the desk; the
> app has a settings screen today".

If the message already carries the starting point, say what you took it to be, and go.

Offer the tutorial in the same breath:

> Or if you'd rather see the flow first, I can run it as a tutorial on a worked
> example: the adoption tracker's settings.

Tutorial mode runs the same steps on the worked example at the end of this skill, with
the reasoning at each gate spelled out. It writes nothing unless the operator asks to
keep what was built.

## Read the situation: new or existing, create or update

Work out three things before step 1, and say what you took them to be in one line.

- **Are there journeys?** Without them no setting can name its journey: say so, and
  offer `desk-map-journeys` first.
- **Is there a schema already?** It exists where `settings.json` holds a `settings`
  list. Settings may also exist only in code or on screens; list where you found them.
- **Is there a desk?** One exists where `desk.js` declares `navigationItems` or a plain desk links its pages in native navigation. If so, read its Info tab and the head of this tab first: they say
  what is ruled and how far the tab is. The schema is the desk's `settings` tab: if it
  is new, add it to navigationItems or the plain navigation and start its page from this skill's
  `tab.json`; write the page under its head, set the head's state, and add what the
  owner rules to Info. Nothing needs building. If there is no desk, the page stands
  alone, as it always can.

**When in doubt about create or update, ask. Never guess.**

## Every step is narrated: outcome, path, conclusion

Open every step by telling the operator what it is FOR and how you will get there.
Close it with what it established and what that means for the next step. One sentence
each is enough. The operator can only steer a step they saw coming.

## Asked about the skill: methodology and outcomes first

Asked what this skill does, give the method and the outcome before the list of steps:

> It turns every choice the product hands to its people into one list. Each setting
> names the journey that needs it, who holds it, what it takes and what it starts as.
> You end with one schema the code, the screens and the frames all read, and with fewer
> settings than you started with, because a setting nobody needs is a decision taken.

## The output

```text
settings.json      the schema: the source of truth
settings.html      the page: the settings by group, each with its holder and default
```

```json
{
  "holders": [
    { "id": "board", "name": "A board", "within": "workspace" },
    { "id": "reader", "name": "A reader" }
  ],
  "groups": [
    { "id": "display", "name": "Display" },
    { "id": "display.colours", "name": "Colours", "in": "display" }
  ],
  "settings": [{
    "id": "display.colours.words",
    "name": "Word colours",
    "in": "display.colours",
    "holder": "reader",
    "takes": { "kind": "choice", "among": ["none", "by-kind", "by-gender"] },
    "default": "by-kind",
    "fallsBackTo": "display.colours.board-words",
    "startsFrom": null,
    "needs": [],
    "lockedBy": null,
    "shownIn": ["settings.display"],
    "journey": "reader-reads-a-text",
    "why": "Some readers learn by kind, others find colour distracting."
  }]
}
```

- **A holder** is who or what a value belongs to: a reader, a board, a workspace, a
  device. `within` says what holds it in turn, so a board's setting can be read as "this
  workspace's boards". A setting has exactly one holder; a choice made at two levels is
  two settings.
- **Groups** are a tree: each names the group it is `in`. A setting's `id` is its
  group's path and its own name, so it reads the same in code and on screen.
- **`takes`** says what the value is: a `choice` `among` named options, a `toggle`, a
  `number` with its `min` and `max`, a `text` with its `pattern`, or a thing of the
  product (a board, a language) named by its kind.
- **`default`** is the value before anyone chooses.
- **`fallsBackTo`** names the setting whose value applies while this one is unset: a
  reader's own word colours fall back to the board's.
- **`startsFrom`** names the setting a new holder copies once, when it is created: a new
  board's colours start from its creator's choice, and then live on their own.
- **`needs`** lists the settings and values this one requires, and **`lockedBy`** the
  setting that, when set, takes the choice away from this one.
- **`shownIn`** names the views where it can be changed, as `desk-model-domains` names
  them; **`journey`** and **`why`** are its reason to exist.

## The five steps

### 1. Find the candidates

Walk every journey and every view. List each place where someone could choose how the
product behaves, in their words, with the journey it comes from. Add every setting that
already exists in code or on a screen, and where it lives.

Outcome gate: **every candidate names a journey and a person, or is marked as having
none.**

### 2. Keep, decide or drop

For each candidate, recommend one of three: **keep** it as a setting; **decide** it in
the design, because one answer serves every person; or **drop** it, because no journey
needs it. Ask the operator about each. A candidate with no journey is never kept
without the operator saying so.

Outcome gate: **every candidate is kept, decided or dropped by the operator.**

### 3. Holders and groups

Give each setting its holder. Where two holders could hold the same choice, ask; if both
do, it is two settings, and the narrower one falls back to the wider one. Then group the
settings as the people who change them would look for them, not as the code stores them.

Outcome gate: **every setting has one holder and one group.**

### 4. Values, defaults and links

Give each setting what it takes and its default. Write every `fallsBackTo`, `startsFrom`,
`needs` and `lockedBy`, and check each one names a setting that exists. A choice drawn
as a list of options names every option: never "and so on".

Outcome gate: **every setting has a value kind, a default, and links that resolve.**

### 5. Write the page and hand on

Write `settings.json` and the page: the groups in order, each setting with its holder,
what it takes, its default and its links in words. Tell the operator which views need a
frame for changing a setting, and hand those to `desk-draw-frames`.

Outcome gate: **the page is written, and every view a setting is shown in is named.**

## Running as an update

- A new journey may need a new setting: run steps 1 and 2 for it alone.
- A dropped or decided candidate stays listed with its reason, so it is not proposed
  again.
- A setting is never renamed in place: its `id` is what code and screens read. A new
  name is a new setting, and the old one says what replaced it.

**Say what else may now be out of date.** A new setting usually needs a control in a
frame and a sentence in a journey. Name them; do not change them yourself.

## Response format

```markdown
Situation: journeys <found | none>, schema <found at … | new>, desk: <found | none>

- [ ] 1. Candidates: <n>; without a journey: …
- [ ] 2. Kept: <n>; decided in the design: <n>; dropped: <n>
- [ ] 3. Holders: …; groups: …
- [ ] 4. Links: <n> fall back, <n> start from, <n> need, <n> locked; all resolve: <yes | no>
- [ ] 5. Page written at <place>; views that need a frame: …

Judgment calls made without the operator: …
```

## Worked example: the adoption tracker

An application that shows how far four apps have moved to a new design system. Its
settings screen offered nine options.

What the tutorial should bring out:

- **Step 2.** "Rows per page" had no journey: nobody chose it, the default was always
  kept. It was decided in the design (show all, with a filter) and dropped as a setting.
- **Step 3.** "Mark stalled apps" was asked for by stewards and by each app's team.
  It became two settings: the steward's for every app, and the team's own, which falls
  back to the steward's when unset.
- **Step 4.** "Weekly digest" needed an email address the product did not hold. The
  setting was kept, with `needs` naming the address, and the gap went to the journeys.

## Related skills

- `desk-map-journeys` — the journeys every setting names
- `desk-model-domains` — the views a setting is shown in
- `desk-draw-frames` — the frames where settings are changed
- `desk-assemble` — gives the schema its tab when the product has a desk

## Support

If this skill leads somewhere broken — a command that errors, guidance that
contradicts what the live system answers, a gap the flow cannot cover — you are not
stuck:

- Raise an issue in the pragma-core repo: https://github.com/canonical/pragma-core/issues —
  include the skill name, what was run, and expected vs. actual outcome.
- Or contact the design-system team owners directly through your organization's
  professional messaging channels for assistance.
