---
name: desk-animate-frames
description: Show an interaction over a product's drawn frames as a short clip (a tap, a slide, a scroll, typed words), one clip per journey, with a symbol per kind of interaction and a caption per step; also runs as a guided tutorial on a worked example
---

# Animate Frames

Keep the existing delivery mode. In a collection follow `desk-context` and link new plans from All plans.
For visualisations replace `dist/reading.js` with `dist/desk.js` at the same pin or local path. Load one bundle. Preserve HTML fallback content.

Show what happens between two frames. A clip plays over the frames `desk-draw-frames`
produced: it shows a frame, draws the interaction on it (a finger, a pointer, a key),
then cuts to the frame that results. The result is a page of clips, each tied to the
journey it shows.

**A clip adds no design.** Every frame in it exists in the catalogue already, and the
clip only says which interaction leads from one to the next. When a clip needs a frame
that does not exist, the frame is missing. Draw it, or take the question to the studio;
never hide the gap behind a quick cut.

In a fresh session, orient first:

```bash
pragma capabilities
```

The design-system graph holds no clips. The clips are played by `@canonical/motion-control`, a
small player with no dependencies; its own skill, `design-motion-frames`, ships inside
that package and is the reference for the cast format and the player's options. This
skill is the method around it: which clips to make, and what each must prove.

## Optional desk components

When drawing motion controls, check the page for the element or its
runtime and the project for an installed or linked `@canonical/lit-desk`.
Reuse it automatically when available. If missing, offer to install
`@canonical/lit-desk` for motion controls and wait for consent before installing.
Keep the HTML fallback in every case. Respect a plain HTML choice across the desk.

Use desk-motion-frame for trusted data-frame snapshots and one application/json scene. Supply the caption and notes slots, including a text account of the change. The component includes motion-control. Do not mount another player on the same frame. See `desk-assemble` for installation and integration.

## Working mode: assistant to a design authority

Most of the time this skill runs with an operator who owns the design. They are the
authority. You are the assistant whose job is to make them successful:

- Say which step comes next and why.
- Do the legwork yourself. Write the casts, check them, look at the moments.
- Bring each decision as a recommendation plus a question, never as a fait accompli.
  Which interaction a view answers to is a design decision, not a detail of the clip.

Full autonomy is the exception. Run the whole flow alone only when explicitly asked to.
Then the final report lists each judgment call.

Decision gates — pause at each and resolve it WITH the operator:

1. Create or update, whenever the signs leave any doubt.
2. Which journeys get a clip.
3. Any interaction the frames do not already settle: a tap or a hold, how far a slide
   goes.
4. Any frame a clip needs that the catalogue lacks.

## When to Use

- A journey passes through frames and a reader cannot tell how one leads to the next
- A gesture is the design: a slide, a drag, a scroll that keeps something in place
- A studio round explores movement, and a still cannot show it

## When NOT to Use

- The frames are not drawn — use `desk-draw-frames` first
- The question is what the view should be — use `desk-run-studio`
- Polished transitions and easing — a clip cuts from frame to frame on purpose; the
  product's motion design is separate work
- A demo of the built product — record the product

## Opening move: ask, or offer the tutorial

Unless the first message already names the work, ask for the starting point as a
suggestion carrying an example, not as a form to fill in:

> To get started, tell me which journey to show and where the frames are. Something
> like "the app owner finding why an app stalled; the frames are in `frames.html`".

If the message already carries the starting point, say what you took it to be, and go.

Offer the tutorial in the same breath:

> Or if you'd rather see the flow first, I can run it as a tutorial on a worked
> example: one clip of the app owner's journey through the adoption tracker.

Tutorial mode runs the same steps on the worked example at the end of this skill, with
the reasoning at each gate spelled out. It writes nothing unless the operator asks to
keep what was built.

## Read the situation: new or existing, create or update

Work out three things before step 1, and say what you took them to be in one line.

- **Are there frames?** Look for elements with a `data-frame` attribute, or
  `frames.json`. Without frames there is nothing to play over: say so and stop.
- **Are there clips already?** They exist where `casts.json` holds a list of scenes.
- **Is there a desk?** One exists where `desk.js` declares `navigationItems` or a plain desk links its pages in native navigation. If so, read its Info tab and the head of this tab first: they say
  what is ruled and how far the tab is. The page of clips is the desk's `motion` tab: if it is new,
  add it to navigationItems or the plain navigation and start its page from this skill's `tab.json`;
  write the page under its head, set the head's state, and add what the owner rules
  to Info. Nothing needs building. If there is no desk, the page of clips stands alone, as it
  always can.

**When in doubt about create or update, ask. Never guess.**

## Every step is narrated: outcome, path, conclusion

Open every step by telling the operator what it is FOR and how you will get there.
Close it with what it established and what that means for the next step. One sentence
each is enough. The operator can only steer a step they saw coming.

## Asked about the skill: methodology and outcomes first

Asked what this skill does, give the method and the outcome before the list of steps:

> It shows how the frames connect. Each clip follows one persona through one journey:
> a frame, the interaction drawn on it with a symbol you can read at a glance, then
> the frame that results. Every step carries a caption. You end with clips that play
> in a page, can be saved as GIFs, and fail a check when a frame they need is gone.

## The output

```text
casts.json      the scenes: the source of truth for what each clip shows
motion.html     the page of clips, with the legend of symbols
```

A scene is a list of steps. A step shows a frame, or draws an interaction on the frame
in view:

```json
{
  "id": "stalled", "title": "Finding why an app stalled", "clip": true,
  "about": { "kind": "journey", "name": "app owner" },
  "steps": [
    { "frame": "overview.stalled", "hold": 1200, "chapter": "Notice",
      "say": "One app is marked as stalled." },
    { "do": "tap", "on": ".app.stalled", "say": "A tap on its row." },
    { "frame": "app.reasons", "hold": 1800, "chapter": "Understand",
      "say": "The app's page opens on the reasons." }
  ]
}
```

- **A scene** runs two to ten seconds and proves one thing. **A clip** (`"clip": true`)
  runs twenty to thirty seconds and follows a journey.
- `about` ties the clip to what it shows. A clip of a journey names the persona.
- `chapter` names a part of a clip. **A clip's chapters are the journey's jobs, in the
  journey's order.** That is what makes a clip checkable against `journeys.json`.
- `say` is the caption, in the reader's words: what they see, never the mechanism.

**One symbol per kind of interaction**, the same in every clip: a ring for a finger
(tap, hold, slide, drag), a pointer for a mouse (move, click, wheel), a keycap for a
key. The symbols have a colour of their own that the product uses nowhere, so nobody
takes them for part of the design. The page shows the legend once.

**What the page's styles do for a pointer or for focus shows in a clip.** The player
marks what a step hovers, presses, focuses and has visited, and mirrors the page's own
`:hover`, `:active`, `:focus` and `:visited` rules onto its marks. Aim a step at the
element the rule is written for.

Like every tab's page, the page of clips stands alone: the player and the casts are
inlined, so it opens from disk with a double-click.

**A clip can go into a deck.** The same clip records as a video or a GIF on a slide of
the deck's size: framed, the whole figure with its title and caption; bare, the screen
alone, as large as the slide allows, which suits a slide about one interaction. The
recording takes a speed, so a long clip can be shown faster, and a title and a caption
in the slide's own type. Record a video for a presentation and a GIF for a document or
a chat. A slide shows the keys as they are pressed when the clip types or presses
keys, so a reader of the deck sees what was typed.

## The five steps

### 1. Choose the clips

One clip per journey, starting with the journey the product exists for. Add a short
scene only for a gesture that a clip passes over too fast to read. List them, each with
what it must prove in one sentence.

Outcome gate: **the operator has agreed the list, and each entry says what it proves.**

### 2. Lay each clip on its journey

Write the journey's jobs as the clip's chapters. Under each, name the frames the
persona passes through. A job with no frame is a gap: it goes back to `desk-draw-frames`,
or to `desk-run-studio` when it needs options first.

Outcome gate: **every chapter is a job of the journey, and every frame it names is in
the catalogue.**

### 3. Write the steps

Between each two frames, write the interaction that leads from one to the other, aimed
at the element it lands on. Where the frames do not settle which interaction it is,
ask. Give each step its caption.

Outcome gate: **every cut between two frames has an interaction or a reason, and every
step has a caption.**

### 4. Check, then look

Run the cast checker; it refuses a scene of the wrong length, a step with no caption,
and a frame the catalogue does not hold. Then look at the moments themselves: pose each
step halfway and see where the symbol lands. A clip that plays is not a clip that is
right.

Outcome gate: **the check is clean, and every step has been looked at, at rest and
halfway.**

### 5. Publish and hand on

Write the page with its legend. Watch each clip once from start to end at normal speed,
then tell the operator what each one shows and which gaps it found.

When the operator asks for slides, record the clips they name on slides of the deck's
size, and look at each file once before handing it over: the first picture, one in the
middle of an interaction, and the last.

Outcome gate: **the page is written, and every gap is with `desk-draw-frames` or
`desk-run-studio`.**

## Running as an update

An update follows the frames and the journeys.

- A frame that changed inside may have moved what a step aimed at. Run the check and
  look at the steps on that frame again.
- A journey whose jobs changed order changes its clip's chapters. A clip whose chapters
  no longer match the journey is wrong, however well it plays.
- A clip that no longer applies is archived, not deleted.

**Say what else may now be out of date.** Writing a clip often shows that a frame is
missing or that a journey skips a step. Name those; do not fix them yourself.

## Response format

```markdown
Situation: frames <found at … | none>, clips <found | new>, desk: <found | none>

- [ ] 1. Clips chosen: <n>; scenes: <n>; each proves: …
- [ ] 2. Chapters match jobs: <yes | what differs>; frames missing: …
- [ ] 3. Steps written; interactions the operator decided: …
- [ ] 4. Check: <clean | findings>; moments looked at: <n> of <n>
- [ ] 5. Page written at <place>

Gaps handed on: … (to desk-draw-frames | to desk-run-studio)
Judgment calls made without the operator: …
```

## Worked example: why an app stalled

The app owner's journey through the adoption tracker: notice the stalled app,
understand why, decide what to do.

What the tutorial should bring out:

- **Step 2.** The journey has three jobs and the catalogue had frames for two. "Decide
  what to do" had no frame. The clip was written with two chapters and the gap went to
  the studio, instead of ending on an invented frame.
- **Step 3.** Nothing said whether a row opens on a tap or on a slide. The operator
  ruled a tap; that ruling went to the record, not only into the cast.
- **Step 4.** The check was clean and the tap still landed on the wrong row: the
  selector matched the first row, not the stalled one. Only looking found it.

## Related skills

- `desk-draw-frames` — the frames every clip plays over
- `desk-map-journeys` — the journeys whose jobs are a clip's chapters
- `desk-run-studio` — where a gap a clip uncovers is explored
- `desk-assemble` — gives the clips their tab when the product has a desk

## Support

If this skill leads somewhere broken — a command that errors, guidance that
contradicts what the live system answers, a gap the flow cannot cover — you are not
stuck:

- Raise an issue in the pragma-core repo: https://github.com/canonical/pragma-core/issues —
  include the skill name, what was run, and expected vs. actual outcome.
- Or contact the design-system team owners directly through your organization's
  professional messaging channels for assistance.
