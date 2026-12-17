---
name: desk-design-signage
description: Define a product's signage, the small fixed set of signs (a colour, a rule, a letter, a mark, a place) that mean the same thing in every view, as a register of signs and the rules they obey; a working draft; also runs as a guided tutorial on a worked example
---

# Design Signage

Keep the existing delivery mode. In a collection follow `desk-context` and link new plans from All plans.
For visualisations replace `dist/reading.js` with `dist/desk.js` at the same pin or local path. Load one bundle. Preserve HTML fallback content.

Write down the signs a product uses and what each one means. A sign is anything a
reader learns once and then reads everywhere: a colour that means "this is what the
line is about", a rule that appears only where content scrolls under it, a letter that
gives a word's gender, the place a count always stands. The result is a register: each
sign with its one meaning, its one form and its one place, and the rules all signs
obey.

**One sign, one meaning, one place.** A product's views are drawn at different times by
different hands, and the same idea ends up marked three ways. The register is what a
new frame is checked against, so that a reader who has learned a sign in one view can
trust it in the next.

**This skill is a working draft.** The method below is settled enough to use. What is
not settled is how a sign relates to the rest of the design-system graph: whether a
sign is a kind of modifier, a use of a token, or a thing of its own, and how a register
is linked to the blocks that carry its signs. Until that is decided the register is a
file beside the frames. Say so to the operator when it matters, and do not invent the
link.

In a fresh session, orient first:

```bash
pragma capabilities
```

Use the design-system graph for the forms a sign can take: `pragma token list` for
colours and borders, `pragma modifier list` for variants a block already has.

## Optional desk components

When drawing the action and entity matrix, check the page for the element or its
runtime and the project for an installed or linked `@canonical/lit-desk`.
Reuse it automatically when available. If missing, offer to install
`@canonical/lit-desk` for the action and entity matrix and wait for consent before installing.
Keep the HTML fallback in every case. Respect a plain HTML choice across the desk.

When a sign is bound to an action, check its key, gesture and hint against the entity and verb in desk-grammar-table. Distinguish an unbound action from an inapplicable pairing. See `desk-assemble` for installation and integration.

## Working mode: assistant to a design authority

Most of the time this skill runs with an operator who owns the design. They are the
authority. You are the assistant whose job is to make them successful:

- Say which step comes next and why.
- Do the legwork yourself. Read the frames, list what recurs, draft the register.
- Bring each decision as a recommendation plus a question, never as a fait accompli.
  What a sign means is the operator's to say.

Full autonomy is the exception. Run the whole flow alone only when explicitly asked to.
Then every sign stays marked as a guess, and the final report lists each judgment call.

Decision gates — pause at each and resolve it WITH the operator:

1. Create or update, whenever the signs leave any doubt.
2. Each sign's meaning.
3. Each clash: one meaning with two forms, or one form with two meanings.
4. What a reader may set for themselves.

## When to Use

- Frames from several rounds mark the same idea in different ways
- A new view is being drawn and nobody can say which colour or rule to use
- A ruling in the studio is about a sign, not about one view

## When NOT to Use

- The design system's own tokens and modifiers — those are in the graph; signage is
  what one product means by them
- Drawing the views — use `desk-draw-frames`, and check the frames against the register
- An open question about a sign — use `desk-run-studio`; the register records rulings
- Icons as a set, or a visual identity — separate work

## Opening move: ask, or offer the tutorial

Unless the first message already names the work, ask for the starting point as a
suggestion carrying an example, not as a form to fill in:

> To get started, tell me which frames to read and one sign you already rely on.
> Something like "the tracker's frames in `frames.html`; red always means stalled".

If the message already carries the starting point, say what you took it to be, and go.

Offer the tutorial in the same breath:

> Or if you'd rather see the flow first, I can run it as a tutorial on a worked
> example: the adoption tracker's five signs.

Tutorial mode runs the same steps on the worked example at the end of this skill, with
the reasoning at each gate spelled out. It writes nothing unless the operator asks to
keep what was built.

## Read the situation: new or existing, create or update

Work out three things before step 1, and say what you took them to be in one line.

- **Is there a register already?** One exists where `signage.json` holds a `signs`
  list.
- **Are there frames?** Signs are read off what is drawn. With no frames, the register
  can only hold intentions; say so.
- **Is there a desk?** One exists where `desk.js` declares `navigationItems` or a plain desk links its pages in native navigation. If so, read its Info tab and the head of this tab first: they say
  what is ruled and how far the tab is. The register is the desk's `signage` tab: if it is new,
  add it to navigationItems or the plain navigation and start its page from this skill's `tab.json`;
  write the page under its head, set the head's state, and add what the owner rules
  to Info. Nothing needs building. If there is no desk, the register stands alone, as it
  always can.

**When in doubt about create or update, ask. Never guess.**

## Every step is narrated: outcome, path, conclusion

Open every step by telling the operator what it is FOR and how you will get there.
Close it with what it established and what that means for the next step. One sentence
each is enough. The operator can only steer a step they saw coming.

## Asked about the skill: methodology and outcomes first

Asked what this skill does, give the method and the outcome before the list of steps:

> It writes down what your product's marks mean. I read the frames for everything that
> recurs, you say what each one means, and we settle every case where one idea is
> marked two ways. You end with a short register a new frame can be checked against.

## The output

```text
signage.json     the register: the source of truth for what each sign means
signage.html     the page: every sign drawn, with its meaning, its place and its rules
```

```json
{
  "name": "the product's name",
  "rules": [{ "id": "S.R1", "rule": "", "from": "" }],
  "signs": [{
    "id": "stalled", "meaning": "this app has made no progress for thirty days",
    "form": "a red tag reading Stalled", "place": "the end of the app's row",
    "shown": "always", "settable": false,
    "values": [{ "value": "", "form": "" }],
    "from": "R3.Q1", "guess": false
  }]
}
```

- `meaning` is one sentence a reader of the product would agree with. A sign whose
  meaning needs two sentences is two signs.
- `form` is what is drawn; `place` is where it always stands.
- `shown` says when: `always`, or the condition. **Prefer always.** A sign that appears
  only when its value differs from the usual one teaches the reader nothing on the day
  it is absent: a road shows its speed limit even where there is none. Where a sign has
  nothing to say, it says so with a form of its own, kept apart from the form for
  "not applicable".
- `settable` says whether a reader can choose the form for themselves (a letter or an
  icon, shown or hidden), and `values` lists the forms a sign with several values takes.
- `from` cites the ruling. `guess` marks a sign the operator has not confirmed.

**The rules** are what every sign obeys. They are few, and each exists because a clash
was found. Typical ones:

- A form is used for one meaning only. A colour that marks one thing marks nothing
  else.
- A sign stands in one place in every view that has it.
- A rule or border is drawn where it does work (content scrolls under it, two regions
  meet) and nowhere for decoration.
- A sign never depends on colour alone.

## The five steps

### 1. Collect

Read every frame and list everything that recurs and is not content: colours, rules
and borders, weights, letters and marks, icons, fixed places. For each, note the frames
it appears in and what it seems to mean there. Read the studio's rulings for signs that
were decided in words and not yet drawn.

Outcome gate: **every recurring mark is listed with where it appears.**

### 2. Name the meanings

Take the list to the operator one mark at a time: "this seems to mean X; does it?"
Write each confirmed meaning in one sentence. A mark that means nothing is decoration:
propose removing it.

Outcome gate: **every mark has a meaning the operator confirmed, or is listed for
removal.**

### 3. Settle the clashes

Lay the list out both ways: by meaning, to find one idea marked several ways; and by
form, to find one mark used for several ideas. Each clash is a question with options
and a recommendation. A clash that needs drawing to settle goes to `desk-run-studio` as the
brief of a round.

Outcome gate: **no meaning has two forms and no form has two meanings, or the clash is
with the studio.**

### 4. Write the rules and the register

Write each sign with its form, place and when it is shown. Write a rule only where a
clash showed the need for one. Ask what a reader may set for themselves.

Outcome gate: **every sign has one meaning, one form and one place, and every rule
names the clash it came from.**

### 5. Check the frames and hand on

Read the frames against the register and list every frame that breaks it. Those go to
`desk-draw-frames`. Then write the output.

Outcome gate: **the register is written, and every frame that breaks it is listed.**

## Running as an update

An update adds or changes one sign at a time.

- A new sign is checked against every existing one for a clash of form before it is
  added.
- A sign whose form changes is changed in every frame, in the same round of work, or
  the register says which frames still show the earlier form.
- A sign is never removed silently. One that no longer applies is marked retired, with
  the ruling.

**Say what else may now be out of date.** A changed sign touches every frame that
carries it, and every clip over those frames. Name them; do not redraw them yourself.

## Response format

```markdown
Situation: register <found at … | new>, frames: <found | none>, desk: <found | none>

- [ ] 1. Marks collected: <n> across <n> frames
- [ ] 2. Meanings confirmed: <n>; proposed for removal: …
- [ ] 3. Clashes: <n> settled, <n> with the studio
- [ ] 4. Register: <n> signs, <n> rules; settable by the reader: …
- [ ] 5. Frames that break the register: …

What else may need updating: … (frames, clips)
Judgment calls made without the operator: …
Open about the method itself: how signs relate to the design-system graph
```

## Worked example: the tracker's five signs

The adoption tracker's frames, drawn over three studio rounds.

What the tutorial should bring out:

- **Step 1.** Eleven recurring marks were collected. Four were the same idea, progress,
  drawn as a bar, a fraction, a colour and a tick.
- **Step 3.** Red meant "stalled" on the overview and "error" in a form. One form, two
  meanings. The operator kept red for stalled and gave errors a form of their own.
- **Step 4.** The progress sign had been hidden for apps at zero. It is shown always
  now, and says zero.
- **The draft.** The operator asked whether "stalled" should be a modifier of the row
  block in the design system. That is the open question about this method. It was
  noted, and the register stayed a file.

## Related skills

- `desk-draw-frames` — the frames the signs are read from and checked against
- `desk-run-studio` — where a clash that needs drawing is settled
- `desk-animate-frames` — clips show a sign changing; the register says what the change means
- `desk-assemble` — gives the register its tab when the product has a desk

## Support

If this skill leads somewhere broken — a command that errors, guidance that
contradicts what the live system answers, a gap the flow cannot cover — you are not
stuck:

- Raise an issue in the pragma-core repo: https://github.com/canonical/pragma-core/issues —
  include the skill name, what was run, and expected vs. actual outcome.
- Or contact the design-system team owners directly through your organization's
  professional messaging channels for assistance.
