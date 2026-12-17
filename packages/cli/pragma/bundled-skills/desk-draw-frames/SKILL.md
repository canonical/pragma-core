---
name: desk-draw-frames
description: Draw a product's views as a catalogue of frames in real HTML, one frame per view and state, each named so it can be cited, judged against the journeys and reused by clips; also runs as a guided tutorial on a worked example
---

# Draw Frames

Keep the existing delivery mode. In a collection follow `desk-context` and link new plans from All plans.
For visualisations replace `dist/reading.js` with `dist/desk.js` at the same pin or local path. Load one bundle. Preserve HTML fallback content.

Draw what the product looks like, one frame at a time. A frame is one view in one
state, drawn in real HTML with the product's own blocks, tokens and content. The result
is a catalogue: every frame named, grouped by view, and tied to the job it serves.

**A frame shows what is ruled.** The catalogue is the design as it stands, not a place
to try things. An idea that is still open is drawn in the studio, and reaches the
catalogue only once the operator has ruled on it. A catalogue that mixes the two can no
longer be built from.

In a fresh session, orient first:

```bash
pragma capabilities
```

Use the design-system graph for what the frames are drawn with: `pragma block list`,
`pragma block lookup <name>`, `pragma token list`.

## Optional desk components

When drawing the frame gallery, check the page for the element or its
runtime and the project for an installed or linked `@canonical/lit-desk`.
Reuse it automatically when available. If missing, offer to install
`@canonical/lit-desk` for the frame gallery and wait for consent before installing.
Keep the HTML fallback in every case. Respect a plain HTML choice across the desk.

Use desk-frame for a drawing with caption and notes slots, and desk-gallery for a collection. Layout accepts wall, pairs or study. Set intrinsic dimensions on images and embedded pages. Check captions, clipping and excess space at narrow and wide sizes. See `desk-assemble` for installation and integration.

## Working mode: assistant to a design authority

Most of the time this skill runs with an operator who owns the design. They are the
authority. You are the assistant whose job is to make them successful:

- Say which step comes next and why.
- Do the legwork yourself. Read the views, draw the frames, name them, check them.
- Bring each decision as a recommendation plus a question, never as a fait accompli.
  Which states deserve a frame, and what a view shows first, is the operator's call.

Full autonomy is the exception. Run the whole flow alone only when explicitly asked to.
Then every frame drawn on a guess is tagged as one, and the final report lists each
judgment call.

Decision gates — pause at each and resolve it WITH the operator:

1. Create or update, whenever the signs leave any doubt.
2. The devices the product is drawn for.
3. The list of frames: which views, which states.
4. Anything drawn that is not yet ruled.

## When to Use

- The views are decided (`desk-model-domains`) and nobody has drawn them
- A ruling has left the studio and needs drawing where the design is kept
- Clips are planned, and need frames to play over
- The views are drawn in a design tool, and the desk needs them as frames

## When NOT to Use

- The answer is still open — use `desk-run-studio`, and come back with the ruling
- Deciding which views exist — use `desk-model-domains`
- Specifying a block for the design system — use `specify-component` or
  `specify-pattern`
- Showing how one frame becomes the next — use `desk-animate-frames`, which plays over
  these frames
- Building the application — frames are drawn HTML, not the product's code

## Opening move: ask, or offer the tutorial

Unless the first message already names the work, ask for the starting point as a
suggestion carrying an example, not as a form to fill in:

> To get started, tell me which views to draw and where the journeys and the domain
> model are. Something like "the tracker's overview and app page; the lists are in
> `docs/design/journeys.json`".

If the message already carries the starting point, say what you took it to be, and go.

Offer the tutorial in the same breath:

> Or if you'd rather see the flow first, I can run it as a tutorial on a worked
> example: the adoption tracker's overview, on a phone and on a wide screen.

Tutorial mode runs the same steps on the worked example at the end of this skill, with
the reasoning at each gate spelled out. It writes nothing unless the operator asks to
keep what was built.

## Read the situation: new or existing, create or update

Work out three things before step 1, and say what you took them to be in one line.

- **Is there a catalogue already?** One exists where `frames.json` holds a `frames`
  list, or where a page holds elements with a `data-frame` attribute.
- **Are there journeys and views?** Look for `journeys.json`. Without it, frames have
  nothing to be judged against: say so, and recommend `desk-map-journeys` and
  `desk-model-domains` first. Go on only if the operator asks to.
- **Is there a desk?** One exists where `desk.js` declares `navigationItems` or a plain desk links its pages in native navigation. If so, read its Info tab and the head of this tab first: they say
  what is ruled and how far the tab is. The catalogue is the desk's `frames` tab: if it is new,
  add it to navigationItems or the plain navigation and start its page from this skill's `tab.json`;
  write the page under its head, set the head's state, and add what the owner rules
  to Info. Nothing needs building. If there is no desk, the catalogue stands alone, as it
  always can.

**When in doubt about create or update, ask. Never guess, and never redraw an earlier
frame on a guess.**

## Every step is narrated: outcome, path, conclusion

Open every step by telling the operator what it is FOR and how you will get there.
Close it with what it established and what that means for the next step. One sentence
each is enough. The operator can only steer a step they saw coming.

## Asked about the skill: methodology and outcomes first

Asked what this skill does, give the method and the outcome before the list of steps:

> It draws the product as it is ruled today, one frame per view and state, in real
> HTML with real content. Every frame has a name and says which job it serves. You end
> with a catalogue a reviewer can walk, a builder can build from, and a clip can play
> over.

## The output

```text
frames.json     the list of frames: the source of truth for what exists and why
frames.html     the catalogue: every frame, drawn, grouped by view
```

```json
{
  "name": "the product's name",
  "devices": [{ "id": "phone", "width": 390 }, { "id": "wide", "width": 1280 }],
  "frames": [{
    "id": "overview.rest", "code": "O1", "view": "overview", "state": "rest",
    "device": "phone", "jobs": ["J1"], "from": "R8.Q1",
    "later": false, "guess": false
  }]
}
```

- **`id` is the frame's name: `<view>.<state>`.** It never changes once another page
  cites it. `code` is the short form a caption shows (`O1`).
- `jobs` are the jobs from `journeys.json` that the frame serves. A frame with no job
  is decoration or scope nobody asked for; raise it.
- `from` cites what the frame was ruled by: a question of a studio round, or a record.
- `later` marks a frame of something ruled for a later release. The catalogue shows it
  as such, and a clip that plays over it says so.
- `guess` marks a frame drawn before its ruling. It is a debt, listed at every
  hand-back until it is ruled or removed.

**Each frame names itself in the page.** The drawn element carries its name and its
code, so anything else can find it without knowing the page's layout:

```html
<div class="screen" data-frame="overview.rest" data-code="O1" data-state="rest"
     data-device="phone">
  <!-- the view, in the product's own markup -->
</div>
```

`desk-animate-frames` collects frames by these attributes. A frame that cannot be found by
its name cannot be played over.

**States are drawn, not implied.** A view is at least: at rest, empty, loading where it
loads, an error where it can fail, and each state the journeys pass through. A state a
pointer or focus produces (hovered, pressed, focused) is the page's own `:hover`,
`:active` and `:focus` rule, written once in the stylesheet; it gets a frame of its own
only when the design starts in that state.

### Frames that live in a design tool

When a view is already drawn in a design tool such as Figma, its frame can come from
there instead of being drawn again. It comes in two forms, and the first is never
skipped:

1. **A still, always.** Export the frame as an image (the tool's own export, or its
   MCP server's screenshot of the node) and save it beside the page, named after the
   frame: `frames/overview.rest.png`. Show it inside the element that names the frame,
   so it is found like any other. A still opens from disk and offline, and it is the
   record of what the frame looked like when it was ruled.
2. **A live embed, when it helps.** The tool's embed address for that one node, in an
   `<iframe>` under the still. It shows the frame as it is now, but only to a reader who
   is online and signed in with access to the file; anyone else sees a loading or a
   sign-in screen. It never replaces the still.

```html
<figure data-frame="overview.rest" data-code="O1" data-state="rest" data-device="phone">
  <img src="frames/overview.rest.png" alt="Overview, at rest">
  <figcaption>From the design file, taken 2 December 2026</figcaption>
  <iframe title="Overview, at rest, in the design file" loading="lazy"
          src="https://embed.figma.com/design/<file key>?node-id=<node id>&embed-host=desk"></iframe>
</figure>
```

In `frames.json` such a frame says where it came from, so it can be taken again:

```json
{ "id": "overview.rest", "drawn": "still",
  "source": { "url": "https://www.figma.com/design/<file key>/?node-id=<node id>",
              "node": "<node id>", "taken": "2026-12-02" } }
```

`drawn` is `html` (the default) or `still`. A still is never edited: when the design
changes, take it again and update `taken`.

**A still cannot do what a drawn frame does.** It has no elements to aim at, so
`desk-animate-frames` cannot play a clip over it, and it shows no hover or focus of its
own. A frame a clip needs, or one whose states matter, is drawn in HTML; its still stays
beside it as the reference it was drawn from. Say which frames are stills when you hand
on.

Like every tab's page, the catalogue carries `frames.json` in its own data block, so
it opens from disk with a double-click. The JSON file stays the source: copy it into
the block whole on every change, and never edit the block by hand.

## The six steps

### 1. Devices

Name the screens the product is drawn for, each with a width. Draw every frame at a
real width, never to fit the page it sits in. One device is a fair answer.

Outcome gate: **the operator has named the devices.**

### 2. The list of frames

For each view from `desk-model-domains`, list the states the journeys pass through, then the
states the view has anyway (empty, loading, error). Each row is a frame: name it, give
it its jobs. Show the list before drawing anything.

Outcome gate: **the operator has agreed the list, and every frame has a job or a
reason.**

### 3. Draw

Draw each frame with what the design system has. Look blocks up before inventing
markup: `pragma block lookup`. Use real content at its real length: the longest name,
the largest number, the language with the longest words.

- One frame is one moment. Two states side by side are two frames.
- A frame is drawn whole: the screen from edge to edge, not a cropped part of it.
- Nothing is drawn that is not ruled, unless it is tagged a guess.
- A view already drawn in a design tool can be brought in as a still instead (see
  "Frames that live in a design tool"); ask the operator which views, and draw in HTML
  every frame a clip will play over.

Outcome gate: **every frame on the list is drawn at its device's width, whole, with
real content.**

### 4. Name them in the page

Give each drawn element its `data-frame`, `data-code`, `data-state` and `data-device`.
Check that every name in `frames.json` is found in the page exactly once, and that
nothing in the page is unnamed.

Outcome gate: **the names in the list and the names in the page are the same set.**

### 5. Walk the journeys

For each journey, name the frames it passes through in order. A step with no frame is a
missing frame or a missing view. A gap that needs options before it needs a drawing
goes to `desk-run-studio` as the brief of a round. Do not fill it with a guess to make the
walk pass.

Outcome gate: **each journey is walked, and each gap is a frame to draw or a brief for
the studio.**

### 6. Check and hand on

Look at every frame in both themes and at each device's width. Read every outcome gate
again. Then write the output.

`desk-animate-frames` takes it from there for the moments a still cannot show.

Outcome gate: **the gates hold, the output is written, and every guess is listed.**

## Running as an update

An update redraws only the frames a ruling touched.

- A frame's `id` never changes. A view that is renamed keeps its frames' names, or the
  rename is done everywhere that cites them, in the same change.
- A frame that no longer applies is removed from the catalogue only when nothing cites
  it. Look for clips and for other pages first.
- A frame drawn from a new ruling says so in `from`.

**Say what else may now be out of date.** Clips play over these frames by name, and by
what is inside them: a clip aims its steps at elements of a frame. Before finishing,
name the clips whose frames changed. Name them; do not update them yourself.

## Response format

```markdown
Situation: catalogue <found at … | new>, journeys: <found | none>, desk: <found | none>

- [ ] 1. Devices: …
- [ ] 2. Frames listed: <n> across <n> views; with no job: …
- [ ] 3. Drawn: <n>; drawn on a guess: …
- [ ] 4. Named: list and page agree (or: what differs)
- [ ] 5. Journeys walked: <n>; gaps: … (to draw | to the studio)
- [ ] 6. Gates re-read: hold (or: what failed)

What else may need updating: … (for instance the clips over these frames)
Judgment calls made without the operator: …
```

## Worked example: the tracker's overview

The adoption tracker's overview lists four apps and how far each has moved.

What the tutorial should bring out:

- **Step 2.** The first list had the overview at rest and nothing else. The journeys
  pass through "no app selected" and "one app stalled", and the view has an empty
  state before any app is tracked. Four frames, not one.
- **Step 3.** The longest app name wrapped onto three lines on the phone. That was
  found by drawing the real name, and went to the studio as a question.
- **Step 4.** One frame had been copied and still carried its source's name. The check
  found two elements for one name.
- **Step 5.** The app owner's journey had a step with no frame: seeing why an app
  stalled. It became the brief of a studio round, not a guessed frame.

## Related skills

- `desk-map-journeys` and `desk-model-domains` — the jobs and the views every frame is drawn for
- `desk-run-studio` — where an open question is explored before it becomes a frame
- `desk-animate-frames` — clips of interactions, played over these frames
- `desk-design-signage` — the rules for signs that recur across frames
- `specify-component` and `specify-pattern` — for a block the frames need and the
  design system lacks
- `desk-assemble` — gives the catalogue its tab when the product has a desk

## Support

If this skill leads somewhere broken — a command that errors, guidance that
contradicts what the live system answers, a gap the flow cannot cover — you are not
stuck:

- Raise an issue in the pragma-core repo: https://github.com/canonical/pragma-core/issues —
  include the skill name, what was run, and expected vs. actual outcome.
- Or contact the design-system team owners directly through your organization's
  professional messaging channels for assistance.
