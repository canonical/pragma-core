---
name: desk-run-studio
description: Run a design studio in rounds, each a set of drawn explorations that commits to nothing and ends in questions, with a ledger of what was asked, ruled and carried forward; also runs as a guided tutorial on a worked example
---

# Run Studio

Keep the existing delivery mode. In a collection follow `desk-context` and link new plans from All plans.
For visualisations replace `dist/reading.js` with `dist/desk.js` at the same pin or local path. Load one bundle. Preserve HTML fallback content.

Explore a design question by drawing answers to it, in rounds. A round is a set of
explorations, from the classical to the daring, drawn in the product's own language and
ending in the questions it needs answered. The result is a studio: the rounds, a ledger
of their questions, and one page that says where the design stands.

**A round commits to nothing.** It is a staging set. Nothing drawn in the studio is
part of the design until the operator has ruled on it and it has been drawn again where
the design is kept. This is what makes the studio a safe place to try a daring idea,
and it only holds while the line between the studio and the design stays sharp.

In a fresh session, orient first:

```bash
pragma capabilities
```

The design-system graph holds no rounds. Use it for the blocks and tokens the
explorations are drawn with (`pragma block list`, `pragma token list`).

## Optional desk components

When drawing the studio gallery, check the page for the element or its
runtime and the project for an installed or linked `@canonical/lit-desk`.
Reuse it automatically when available. If missing, offer to install
`@canonical/lit-desk` for the studio gallery and wait for consent before installing.
Keep the HTML fallback in every case. Respect a plain HTML choice across the desk.

Embed drawings with desk-frame or desk-motion-frame in a desk-gallery. Keep standalone rounds and full-size links intact. Check the combined page from disk and preserve the ledger and existing fragment IDs. See `desk-assemble` for installation and integration.

## Working mode: assistant to a design authority

Most of the time this skill runs with an operator who owns the design. They are the
authority. You are the assistant whose job is to make them successful:

- Say which step comes next and why.
- Do the legwork yourself. Draw the explorations, keep the ledger, write the page.
- Bring each decision as a recommendation plus a question, never as a fait accompli.
  Which exploration wins is never yours to decide.

Full autonomy is the exception. Run a round alone only when explicitly asked to. Then
every question stays open, and the final report lists each judgment call.

Decision gates — pause at each and resolve it WITH the operator:

1. Whether the request is a fix to the round in view or a new round.
2. The brief of a new round.
3. Each question of the round: a ruling, a leaning, or carried forward.
4. What leaves the studio, and where it is drawn again.

## When to Use

- A design question has several plausible answers and they are cheaper to draw than to
  argue
- Review of the design found a gap that needs options before it needs a decision
- An earlier round's questions are answered and the next ones have appeared

## When NOT to Use

- The answer is already ruled and only needs drawing — use `desk-draw-frames`
- The question is who uses the product or how it is divided — use `desk-map-journeys` or
  `desk-model-domains`; the studio starts from their output
- Showing an interaction over time — use `desk-animate-frames`
- Recording a decision — the ledger points to the repository's records, it does not
  replace them

## Opening move: ask, or offer the tutorial

Unless the first message already names the work, ask for the starting point as a
suggestion carrying an example, not as a form to fill in:

> To get started, tell me the question this round should explore, in a sentence.
> Something like "how does a long list show which group a row belongs to while it
> scrolls".

If the message already carries the starting point, say what you took it to be, and go.

Offer the tutorial in the same breath:

> Or if you'd rather see the flow first, I can run it as a tutorial on a worked
> example: three rounds on how the adoption tracker shows an app that has stalled.

Tutorial mode runs the same steps on the worked example at the end of this skill, with
the reasoning at each gate spelled out. It writes nothing unless the operator asks to
keep what was built.

## Read the situation: new or existing, create or update

Work out three things before step 1, and say what you took them to be in one line.

- **Is there a studio already?** A studio exists where `studio.json` holds a `rounds`
  list. If there is none, this is round 1.
- **Is there a desk?** One exists where `desk.js` declares `navigationItems` or a plain desk links its pages in native navigation. If so, read its Info tab and the head of this tab first: they say
  what is ruled and how far the tab is. The studio is the desk's `studio` tab: if it is new,
  add it to navigationItems or the plain navigation and start its page from this skill's `tab.json`;
  write the page under its head, set the head's state, and add what the owner rules
  to Info. Nothing needs building. If there is no desk, the studio stands alone, as it
  always can.
- **Which round is in view?** The open round with the highest number. Read its
  questions before anything else: they are the agenda.

### A fix or a new round

This is the decision that goes wrong most often, so it has a rule.

**The rules below are proposals, and the studio's page holds the ones in force.** A
desk's Studio tab starts with them in a section "The rules of this tab", marked as
proposed. The operator may change them there, and from then on the page's rules win
over the ones in this skill: read that section before anything else, and never change
it without the operator's word.

**Update the round in view only to repair it.** A repair makes a drawing say what the
round already meant: a drawing that is wrong, unclear, or against something already
ruled. It adds no option and changes no question. It is logged in the round as a fix.

**Everything else is a new round.** Start one when any of these holds:

- the operator asks for alternatives, a variant or a new idea;
- a review has come back;
- the model behind the drawings changes;
- the set of questions changes.

The round it supersedes is marked `replaced`, with the number of the round that
replaces it. A request to "fix round 7" that needs a new option is a new round; say so
before drawing:

> That changes what round 7 proposes, not how it is drawn. I'll draw it as round 8 and
> mark 7 as replaced. Round 7 stays as it was shown.

**Nothing shown is ever lost.** A repair or a new round adds; it never removes an
exploration the operator has seen. A new round that adds C beside A and B links back to
A and B where they were drawn, and its index line says so.

**A closed or replaced round is never redrawn.** It is the record of what was shown
when its questions were answered. Each round therefore carries its own styles, so a
later change of style cannot reach back into it.

**When in doubt, ask. Never guess, and never redraw an earlier round on a guess.**

## Every step is narrated: outcome, path, conclusion

Open every step by telling the operator what it is FOR and how you will get there.
Close it with what it established and what that means for the next step. One sentence
each is enough. The operator can only steer a step they saw coming.

## Asked about the skill: methodology and outcomes first

Asked what this skill does, give the method and the outcome before the list of steps:

> It explores a design question by drawing several answers to it, and commits to none.
> Each round ends in questions. You rule on them, lean, or carry them forward, and the
> ledger keeps which. What you rule leaves the studio and is drawn again in the frames.
> You end knowing where the design stands and what is still open.

## The output

```text
studio.json        the rounds' ledger and where the design stands: the source of truth
studio.html        the page: the index, where we stand, then every round, newest first
rounds/08.html     one page per round, self-contained, never redrawn once closed
rounds/08.proto.html  an interactive prototype a round carries, when it has one
```

```json
{
  "name": "the product's name",
  "standing": {
    "reference": 8,
    "ruled": [{ "what": "", "question": "R7.Q2", "record": "", "drawnIn": "" }],
    "notDrawn": [{ "what": "", "question": "R8.Q1" }]
  },
  "rounds": [{
    "n": 8, "title": "", "date": "2026-01-31", "state": "open",
    "brief": "the question this round explores, in a sentence",
    "from": "what triggered it: a request, a review, a question carried from a round",
    "replaces": 7,
    "explorations": [{ "id": "A", "title": "", "stance": "classical",
      "drawings": ["8.1", "8.2"], "prototype": "rounds/08.proto.html" }],
    "fixes": [{ "date": "", "what": "" }],
    "questions": [{
      "id": "R8.Q1", "question": "",
      "options": ["", ""], "recommended": "",
      "state": "open", "answer": "", "record": "", "carriedTo": "", "drawnIn": ""
    }]
  }]
}
```

- A round's `state` is `open`, `closed` or `replaced`. `replaces` and its mirror
  `replacedBy` appear only where they apply.
- An exploration's `stance` is where it sits between `classical`, `considered` and
  `daring`. A round with one stance is a proposal, not an exploration; say so in its
  brief.
- **A question's `state` is one of six**, and a round's place in the index is drawn
  from them, never written by hand:

  | State | Meaning |
  |---|---|
  | `open` | Asked, not yet discussed. |
  | `interviewed` | Discussed; no answer yet. |
  | `leaning` | The operator inclines one way and has not ruled. |
  | `ruled` | Decided. `answer` quotes the operator; `record` points to where the repository keeps the decision. |
  | `carried` | Still open, and taken up by a later round, named in `carriedTo`. |
  | `dropped` | No longer a question; `answer` says why. |

  **`leaning` is not `ruled`.** "Likely", "probably" and "I think so" are leanings.
  Record them as such and ask again before anything is built on them.
- `standing` is the page's first section, "Where we stand": the one round that is the
  reference today, what is ruled, and what is ruled and not yet drawn outside the
  studio.

**The page reads newest first.** From the top:

1. **The index**, compact: one line per round, the newest first, with its number,
   title, date, state, its count of questions by state, and a link to each prototype it
   carries. A reader finds any round from here without scrolling.
2. **Where we stand**: the reference round, what is ruled, and what is ruled and not
   yet drawn outside the studio.
3. **The rounds themselves, newest first**, each in its own section (`#r8`), so the
   reader starts with the latest work and scrolls back in time.

**Every drawing has a number**, the round's and its place in it: `8.1`, `8.2`, `8.3`.
The number is printed beside the drawing, so the operator can say "8.3 is right, but
without the width" and both of you mean the same picture. An exploration keeps its
letter (`8.B`) for the idea; the number is for the picture. Like every module's
page it carries `studio.json` in its own data block, so it opens from disk. A question
the owner rules leaves the studio for Info, with an identifier, and the studio's ledger
cites it.

## The six steps

### 1. Brief

State the question the round explores in one sentence, what triggered it, and what it
takes as ruled. Read `standing.ruled` first: an exploration that contradicts a ruling
is a proposal to reopen it, and must say so.

Outcome gate: **the operator has agreed the brief, and the round has a number.**

### 2. Draw

Draw the explorations in the product's own language: its real content, its real
blocks and tokens, the sizes it is used at. Aim for three to five, spread from
classical to daring. Each has a letter, a title and one line on what it bets on.

- Draw the hard case, not the easy one: the longest name, the empty list, the narrow
  screen.
- Keep to the brief. An idea the brief did not ask for is noted as a question for a
  later round, not drawn into this one.
- Number every drawing (`8.1`, `8.2`…) and print the number beside it. An
  exploration's letter names the idea (`8.B`); the number names the picture.
- An exploration that only moves can carry an interactive prototype
  (`rounds/08.proto.html`), linked from the round and from the index.

Outcome gate: **every exploration is drawn on the hard case and can be cited.**

### 3. Ask

End the round with the questions it needs answered. Each offers options and a
recommendation. A round with no questions was not an exploration. Write them to the
ledger as `open` before showing the round.

Outcome gate: **the questions are in the ledger, each with options and a
recommendation.**

### 4. Review, when it is called for

A round the operator means to build on can be reviewed first: walked by each persona
from `desk-map-journeys`, or read against it by a reviewer told to find what is wrong. The
review is written into the round as findings. **Findings that change the proposal start
a new round**; they are never patched into the one reviewed.

Outcome gate: **the findings are written, and each is a fix, a question, or the brief
of the next round.**

### 5. Interview

Take the questions to the operator one at a time, each with its recommendation. After
each answer, set the question's state and quote the answer. When the operator rules,
record it where the repository keeps its decisions and put the pointer in `record`.

Outcome gate: **every question is ruled, leaning, carried or dropped, and every ruling
has its record.**

### 6. Close and graduate

A round closes when no question is `open` or `interviewed`. A `leaning` question is
carried into the next round, so the leaning is tested instead of assumed.

**What is ruled leaves the studio.** For each ruling, say where it is drawn again
(a frame from `desk-draw-frames`, a rule in the signage, a clip from `desk-animate-frames`) and
write that in `drawnIn` once it is. Until then it stands in `standing.notDrawn`. What
was not chosen stays in its round, which is why the round is kept.

Update `standing`. Then write the page.

Outcome gate: **the round is closed, `standing` names the reference round, and every
ruling is drawn outside the studio or listed as not yet drawn.**

## Running as an update

Most runs of this skill are updates: a studio exists and a round is in view.

- A repair is logged in the round's `fixes` and changes nothing else.
- A question is never deleted. It is ruled, carried or dropped.
- A ruling that a later round reopens stays in the ledger; the later round says which
  ruling it reopens, and `standing` changes only when the operator rules again.
- When a round is replaced, its open questions are carried to the round that replaces
  it, each by name.

**Say what else may now be out of date.** A ruling touches work outside the studio.
Before finishing, name the frames, signage rules or clips that were drawn on what has
just changed. Name them; do not update them yourself.

## Response format

```markdown
Situation: studio <found at … | new>, round in view: <n>, desk: <found | none>
This request is: <a fix to round n | round n+1, replacing n | round n+1>

- [ ] 1. Brief: "<one sentence>", from <trigger>
- [ ] 2. Explorations: <letters>, stances: …
- [ ] 3. Questions: <ids>
- [ ] 4. Review: <not asked | findings: n>
- [ ] 5. Interview: ruled <ids>; leaning <ids>; carried <ids>; dropped <ids>
- [ ] 6. Round <closed | open>; reference round: <n>; ruled and not drawn: …

What else may need updating: …
Judgment calls made without the operator: …
```

## Worked example: the stalled app

The adoption tracker has to show an app whose move to the design system has stalled.

What the tutorial should bring out:

- **Round 1.** Four explorations, from a red tag on the row to a view of its own. Two
  questions. The operator ruled one and said of the other "probably the tag". That is
  a leaning. It was carried to round 2, not built on.
- **A fix or a new round.** The operator asked to "fix round 1 so the tag also shows
  how long". That adds an option. It became round 2, and round 1 was marked replaced
  and left as shown.
- **Round 2.** A persona review found the app owner never sees the row at all. The
  finding changed the proposal, so it became the brief of round 3.
- **Graduation.** Round 3 closed with two rulings. Both were drawn again as frames, and
  the three explorations that lost stayed in the round, citable.

## Example: a round about the keyboard

A round can be about what the product does from the keyboard. The operator then wants
two things on the page: what can be done on which key, and how it happens. Three
drawings carry it:

- **The regions and the Tab order** on one frame, the regions named beside it:
  "Tab: 1 the list → 2 the detail → 3 the input → 4 the top bar → 1 the list".
- **A keyboard per region**: a drawn keyboard on which every live key says what it
  does there (Enter "open", Space "play", Delete "remove"), a modifier's addition in
  quiet ink on the same key, and dead keys drawn faint. One layout for every region.
- **A scene per pattern**, played under the drawing it belongs to, with the key pressed
  shown at every step and no step that changes the screen without a key:
  "↓ the band moves one row · ↓ a heading is a stop · End the last row".

The appendix `keyboard.md`, next to this file, can be used for such a round. It holds
the conventions to start from, the full list of drawings, the rules for the scenes,
what goes wrong, and the questions the round usually ends with.

## Related skills

- `desk-map-journeys` and `desk-model-domains` — what a round is briefed from and reviewed
  against
- `desk-draw-frames` — where a ruling is drawn again once it leaves the studio
- `desk-animate-frames` — when an exploration is about movement and a still cannot show it
- `desk-design-signage` — when a ruling is a rule about a sign, not about one view
- `desk-assemble` — gives the studio its tab when the product has a desk

## Support

If this skill leads somewhere broken — a command that errors, guidance that
contradicts what the live system answers, a gap the flow cannot cover — you are not
stuck:

- Raise an issue in the pragma-core repo: https://github.com/canonical/pragma-core/issues —
  include the skill name, what was run, and expected vs. actual outcome.
- Or contact the design-system team owners directly through your organization's
  professional messaging channels for assistance.
