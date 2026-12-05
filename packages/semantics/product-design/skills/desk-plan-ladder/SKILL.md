---
name: desk-plan-ladder
description: Plan how a product gets built as a ladder of lanes and pull requests, each with a card the owner approves before work starts, kept as facts a board or a tracker can be drawn from; optionally mirrored into Jira, Linear or GitHub with whatever access the operator has; also runs as a guided tutorial on a worked example
---

# Plan the Ladder

Plan how a product gets built: the work in order, as lanes, and in each lane the
pull requests that climb it. This is the ladder. Every rung has a card that says what it
does, what it leaves out, what it waits for, and how to tell it is done.

The input is what the other tabs decided: the views of `desk-model-domains`, the blocks
of `desk-map-blocks`, the rulings on Info, and, for an existing product, its open pull
requests and branches. The output is one ladder the owner can steer by.

**A ladder is facts, not a drawing.** Every statement on it is something that could be a
node or an edge: a rung with an id, a kind, a state, what it waits for and who climbs it.
A board of Now, Next and Later, the order of the work, the longest path: these are views
worked out from the facts, never kept by hand beside them. Kept this way, the ladder can
be turned into a graph, a board or a tracker's issues without losing anything.

**No rung is built from its title.** A one-line rung lets whoever builds it make the
design decisions nobody saw. Each rung that builds something gets a card, and work
starts only from a card the owner approved.

In a fresh session, orient first:

```bash
pragma capabilities
```

## Working mode: assistant to a design authority

Most of the time this skill runs with an operator: the owner of the product, or someone
who steers its work. They are the authority. You are the assistant whose job is to make
them successful:

- Say which step comes next and why.
- Do the legwork yourself. Read the decisions, the open pull requests and the branches,
  measure what exists, draft the lanes and the cards.
- Bring each decision as a recommendation plus a question, never as a fait accompli.
  Ask about one concrete rung at a time, and say what each option would mean.

Full autonomy is the exception. Run the whole flow alone only when explicitly asked to.
Then no gate can be passed: run to the end, leave every card `proposed`, and list each
judgment call in the final report.

Decision gates. Pause at each and resolve it WITH the operator:

1. Create or update, whenever the signs leave any doubt.
2. The top of the ladder: what it climbs to, and what is out of it.
3. The lanes.
4. Each card, before it is approved, and each open question on it.
5. Every split or merge of rungs.
6. Every write to a tracker, if the ladder is paired with one.

## When to Use

- What a product needs is decided well enough to plan how it gets built
- Work in flight (open pull requests, branches, a long stack) needs sorting into what
  lands, in what order, and what waits
- A plan has one-line items, and the work is going places nobody announced
- A ladder needs updating after merges, new rulings, or a change of direction
- A ladder needs mirroring into a tracker (Jira, Linear, GitHub), or comparing with what the tracker says

## When NOT to Use

- What the product is, or does, is still open: use `desk-map-journeys` and
  `desk-model-domains` first; a ladder orders work, it does not decide the product
- Specifying one block: use `specify-component` or `specify-pattern`; the ladder only
  holds the rung that builds it
- Building a rung: the ladder plans the work, it does not do it
- Tracking one pull request's review: that lives on the pull request

## Opening move: ask, or offer the tutorial

Unless the first message already names the work, ask for the starting point as a
suggestion carrying an example, not as a form to fill in:

> To get started, tell me what the ladder climbs to, for example "the docs site runs on
> the new engine", and point me at what is decided: the desk, the decision records, and
> the repositories with their open pull requests.

If the message already carries the starting point, say what you took it to be, and go.

Offer the tutorial in the same breath:

> Or if you'd rather see the flow first, I can run it as a tutorial on a worked example:
> a tracker that measures design-system adoption across four apps.

Tutorial mode runs the same steps on the worked example at the end of this skill, with
the reasoning at each gate spelled out. It writes nothing, and touches no tracker,
unless the operator asks to keep what was built.

## Read the situation: new or existing, create or update

Work out two things from context before step 1, and say what you took them to be in one
line.

- **New or existing product.** Existing when there is code, open pull requests or
  branches for it. Then work in flight is part of the ladder: every open pull request is
  either a rung, folded into one, or cut, and the ladder says which.
- **Create or update.** Update when a ladder already exists.

**When in doubt about create or update, ask in one plain line with two options. Never
guess, and never change an earlier ladder on a guess.**

**Is there a desk?** One exists where a file named `desk.js` sets `window.desk` with a
`tabs` list. If so, read its Info tab and the head of this tab first: they say what is
ruled and how far the tab is. Read the Domain model and Blocks tabs too: the views and
the blocks are what most rungs build. The page is the desk's `ladder` tab: if it is new,
add it to the list in `desk.js` and start its page from this skill's `tab.json`; write
the page under its head, set the head's state, and add what the owner rules to Info.
Nothing needs building. If there is no desk, the page stands alone, as it always can.

## Every step is narrated: outcome, path, conclusion

Open every step by telling the operator what it is FOR and how you will get there. Close
it with what it established and what that means for the next step. One sentence each is
enough. The operator can only steer a step they saw coming.

Do:

> **Step 4, the cards.** The outcome is a card per rung that you can approve or change.
> I write what each rung brings together and leaves out, measure what it touches today,
> and bring you every open question with options and a recommendation.
>
> …
>
> So: nine cards, three with an open question. A1 cannot start until the slot list is
> ruled. Step 5 orders them.

Don't:

> Step 4: Wrote 9 cards.

## Asked about the skill: methodology and outcomes first

Asked what this skill does, give the method and the outcome before the list of steps:

> It plans how the product gets built, as lanes of pull requests. Each pull request gets
> a card you approve before anyone starts: its goal, what it brings together, what it
> leaves out, what it waits for, and how to tell it is done. Everything is kept as
> facts, so the board, the order and the critical path are worked out, not drawn, and
> the ladder can be mirrored into Jira, Linear or GitHub, with whatever access you have.

## What a ladder is made of

### The top

One sentence: what the ladder climbs to, and how anyone can tell it got there. And what
is out of it. A ladder without a top only ever grows.

### Lanes

A lane is a stream of work that delivers one thing: the router, the engine, the command
line, what a newcomer needs. Name it by what it delivers, not by who works on it. Give it
a letter. Most lanes live in one repository; say which.

### Rungs

A rung is one step of a lane. Its id is the lane's letter and a number: `A1`, `A2`. An
id is never reused, even after the rung is cut or merged into another.

Most rungs are a pull request. Some are not, and their kind says so:

| Kind | What it is | Done when |
|---|---|---|
| `pull-request` | One pull request, reviewable in one sitting | It is merged |
| `experiment` | A short trial with no pull request, to answer one question | The answer is written on the desk |
| `decision` | A ruling the owner makes | The ruling is recorded on Info |
| `review` | A read of something that exists: an audit, a design review | Its findings are written |
| `act` | Something someone does outside the code: a first publish, a setting, an access | It is done, and recorded |

Fields every rung has:

| Field | What it holds |
|---|---|
| `id` | Lane letter and number |
| `kind` | One of the kinds above |
| `title` | For a pull request, its title in the repository's convention (often Conventional Commits; `pragma standard categories` lists the standards, git among them) |
| `state` | `proposed`, `approved`, `building`, `open`, `merged`, `cut` |
| `waitsFor` | What must happen first, each item named: a rung's id, a ruling's id, or an outside event in one line |
| `who` | Who climbs it: a person, a team, or an agent the owner names |
| `link` | The pull request's URL once one exists; before that, the branch or the record. Shown as a link wherever the rung is |

**`waitsFor` names things.** "After the data layer" is prose; `A1` is a fact. A rung that
waits for a ruling names the ruling's id, and the ruling is on Info as an open question
until it is made.

### Cards

A card is the rung written out. It is what the owner approves.

| Part | What it says |
|---|---|
| Goal | One sentence: what is true once it lands |
| Why now | Why this rung, at this place in the ladder |
| Where | Repository, packages, and the branch; the pull request as a link, once there is one |
| Title | The pull request's title |
| Brings together | What the pull request contains, as a short list |
| Left out | What a reader might expect in it, and is not, with where it goes instead |
| Waits for | The `waitsFor` list, explained |
| Done when | Checks anyone can run or read: the gates that pass, the behaviour that shows, the record that exists |
| Rough size | Measured where code exists ("8,800 lines today, about 4,400 after"); estimated, and said to be, where it does not |
| Open | Each open question with its options and a recommendation |
| Who | Who climbs it |
| Risks | What could make it fail or grow |

A card is short. When its "brings together" needs more than about eight lines, the rung
is probably two.

### Size

A rung that is a pull request is one concern someone can review. The owner sets the size
band, and it goes in the tab's rules. Two rules hold whatever the band:

- **Fold small work into the rung that touches the same area.** A follow-up, a rename or
  a fix is not a rung of its own.
- **Split what cannot be reviewed.** A rung that grows past the band is split again, on
  the owner's word, never silently.

### Views of the facts

These are worked out from the rungs, never kept by hand:

- **The board.** Now: approved and building, or open. Next: proposed, and everything it
  waits for is merged, done or ruled. Later: the rest.
- **The order.** Any order that respects `waitsFor`.
- **The longest path.** The chain of `waitsFor` to the top that takes longest.
- **What is blocked on the owner.** Every rung waiting for a ruling.

When a view and the facts disagree, the facts win, and the view is drawn again.

## The output

The ladder sits on the desk's `ladder` tab, or on a page of its own. With the
recommended form, its data is `ladder.json` beside the page, and the page embeds a copy
of it, the way the Journeys tab embeds `journeys.json`.

```json
{
  "top": "",
  "out": [""],
  "edition": "",
  "sources": [""],
  "lanes": [{ "id": "A", "title": "", "delivers": "", "repository": "" }],
  "rungs": [{
    "id": "A1",
    "lane": "A",
    "kind": "pull-request",
    "title": "",
    "state": "proposed",
    "waitsFor": [{ "rung": "" }, { "ruling": "" }, { "event": "" }],
    "who": "",
    "link": "",
    "card": {
      "goal": "", "whyNow": "", "where": "", "brings": [""], "leftOut": [""],
      "doneWhen": [""], "size": "", "open": [{ "question": "", "options": [""], "recommendation": "" }],
      "risks": [""]
    },
    "approved": "",
    "tracker": { "key": "", "url": "", "checked": "" }
  }],
  "folded": [{ "what": "", "into": "" }],
  "cut": [{ "what": "", "why": "" }]
}
```

`edition` is the date of this version of the ladder. `sources` are what it was planned
from. `folded` and `cut` account for every open pull request or old item that is not a
rung of its own, so nothing in flight is dropped silently.

The page shows, in this order: how to read it, with the date of the edition and the
words a state can take; a table of the lanes; what was decided since the last edition, if
anything; then each lane as a table, one row per rung, with its card under the table,
closed until a reader opens it or selects its row; then what was folded and cut. The
board is drawn from the data on the page, not written.

### The lane table

Every lane's table has the same five columns, in this order. A reader who has learned
one lane can read them all, and can run an eye down one column across the whole page.

| Column | What it holds |
|---|---|
| Rung | The id, as a link that opens the card |
| What it does | One or two sentences, with the rulings it rests on as links. No state here |
| Waits for | Ids only, each a link; "Nothing" when it waits for nothing |
| Pull request | The number as a link to it. "Not opened" while there is none. For a rung that is not a pull request, what it is: "None, an experiment" |
| State | One word in a box, then at most one short sentence |

**The state is one word, the same word everywhere.** Use the rung's `state`, or the word
below where the state alone would mislead a reader. Show the same word in the row, on
the card's heading, on the board and in the table of lanes.

| Shown | When |
|---|---|
| `proposed`, `approved`, `building`, `open`, `merged`, `cut` | The rung's state |
| `done` | In place of `merged` for an experiment, a decision, a review or an act: it is finished, and nothing was merged |
| `next` | In place of `proposed` for a rung on the board's Next. Worked out, never kept |

The word carries the meaning; a colour may repeat it and never replaces it. A pull
request that is a draft is `open`, and the sentence after the word says "Draft".

**The sentence after the word says only what a reader must know to act**: what blocks
it, what it is waiting on, or who has it. "Conflicts with main", "Draft; second review
round", "Waiting on the owner: Q.7". Everything else belongs on the card. When the
sentence stops being true, remove it; a stale sentence is worse than none.

**One row, one state.** A row never names two pull requests that can be in different
states. If two pull requests were planned as one rung and one of them merges first, the
row is split, each half keeping a link to the same card or getting its own.

**The table of lanes counts, it does not describe.** Its columns are the lane, the
number of rungs, and how many are merged or done, open, and not yet opened. The counts
are worked out from the rungs, so they cannot disagree with the rows.

Do:

> | Rung | What it does | Waits for | Pull request | State |
> |---|---|---|---|---|
> | [R2](#card-R2) | Group a record of routes | Nothing | [#1494](…) | `open` Conflicts with main since [#1832](…) merged |
> | [A0](#card-A0) | Can the package ship its own compiled queries | Nothing | None, an experiment | `done` Yes, with a condition; not ruled |
> | [B2](#card-B2) | The generator's templates emit the same | [B1](#card-B1) | Not opened | `proposed` |

Don't:

> | Pull request | What it does | State |
> |---|---|---|
> | R2 | Group a record of routes | Pull request 1494, open, based on main. It predates R1 and must be rebased; the root gate was not run |
> | 1493, 1497 | The schema gate and the Markdown package land as they are | Nothing |

**Link every pull request.** Wherever a rung with a pull request appears (its row, its
card, the board, a rung that waits for it, what was folded or cut) its number is a link
to the pull request. The same goes for a paired tracker item. A reader should never have
to search for the pull request a rung names.

**Link every rung id.** Wherever a rung id appears (in a `waitsFor` cell, on the board,
in another card, in what was folded) it links to that rung's row, and opens its card. A
reader follows a dependency with one click.

**Link a branch only where it lasts.** Many teams delete a branch once its pull request
merges, and a link to it then leads nowhere. Link a branch while no pull request exists,
or where the team keeps its branches; otherwise the pull request is the link.

Where the output is committed, that repository's rules and the `git` standards apply
(`pragma standard categories` lists the current set).

## The seven steps

### 1. Read what is decided, and what is in flight

Read the decisions: the desk's Info, the decision records, the Domain model and Blocks
tabs. For an existing product, list every open pull request and branch in the
repositories involved, with its size and what it touches:

```bash
gh pr list --repo <owner/repo> --state open --json number,title,headRefName,additions,deletions,updatedAt
```

Do not plan what is not decided. A rung that would decide something becomes a
`decision` rung, or goes back to the tab that owns the question.

Outcome gate: **the decisions are read; every open pull request and branch is listed.**

### 2. The top

Write the top in one sentence, how to tell it is reached, and what is out of the ladder.

Outcome gate: **the operator has agreed the top and what is out.**

### 3. The lanes

Draft the lanes by what each delivers. Count, per lane, the new pull requests and those
already open. A lane with one rung may belong in another; a lane with fifteen may be two.

Outcome gate: **the operator has agreed the lanes.**

### 4. The rungs and their cards

For each lane, write its rungs in order and a card for each. Fold work in flight into
the rungs where it belongs; list what is folded and what is cut, with why. Measure every
size you can. Bring every open question to the operator with options and a
recommendation, one at a time.

A rung that builds a block names its row on the Blocks tab. A rung that builds a view
names the view.

Outcome gate: **every rung has a card; every open pull request is a rung, folded or cut;
every open question is ruled or recorded as open.**

### 5. What waits for what

Fill every `waitsFor` with ids. Check there is no cycle. Draw the board and the longest
path from the facts, and show them to the operator: they are where a wrong dependency
shows.

Outcome gate: **no rung waits for prose; no cycle; the board and the longest path are
drawn from the facts.**

### 6. Approval

Bring each card to the owner. An approved card gets its date in `approved` and its state
becomes `approved`. Work starts only from an approved card. A card that changes after
approval goes back for approval.

Outcome gate: **every rung in Now has an approved card.**

### 7. Write the ladder

Write the page and its data. Read every outcome gate again against the rungs.

Outcome gate: **the ladder is written; its edition and sources are stated.**

## Paired with a tracker (optional)

A ladder can be mirrored where the team already follows its work: Jira, Linear, GitHub
issues or a GitHub project, or nothing at all. The pairing is optional and loose. The
ladder leads; the tracker is a convenience for the people who live there, not a second
plan to keep in step line by line.

**Use whatever access the operator has.** An Atlassian or Linear connector in the
session, the `gh` command, the team's own command line, or the operator pasting links by
hand: each is fine. This skill requires none of them, and never asks for a token. If
nothing is available, the pairing is simply the links recorded on the rungs.

**What to pair, by default.** Match the team's habits before proposing anything:

| Ladder | Jira | Linear | GitHub |
|---|---|---|---|
| The top, or a lane | An epic | A project, or a milestone | A milestone, or a project |
| A rung | A story or task | An issue | An issue, or the pull request itself |
| `waitsFor` a rung | "is blocked by" | "blocked by" | A line "Waits for #n" in the body |

A rung's id goes at the start of the item's title (`A1 · The data layer, with slots`),
and the item links back to the card on the desk. The card stays on the desk; the
tracker gets the goal and the done-when list at most.

**Light rules:**

- **Read first.** Look for items that already match rungs, by id, by pull request link
  or by title, and pair those before proposing new ones.
- **Ask before writing.** Show what would be created or changed, and send it on the
  operator's word. How much to mirror is theirs to choose: everything, only Now, or
  just the links.
- **Record the link.** A paired rung keeps the item's key and URL in `tracker`.
- **Differences are mentioned, not chased.** On an update, say where the two disagree
  (an item closed while its rung is open, a rung merged while its item is open) and let
  the operator decide. The ladder changes only on their word.

## Running as an update

Most ladders are updated more often than they are written.

**Start every update by finding what moved.** Read the state of every linked pull
request; never mark a rung merged by guess:

```bash
gh pr view <number> --repo <owner/repo> --json state,mergedAt,additions,deletions
```

Then compare: rulings made since the edition, rungs merged, pull requests opened that are
not rungs, a rung grown past the band. Tell the operator what you found before changing
anything.

| What moved | What to do |
|---|---|
| A rung merged | State `merged`, with its link kept; the board is drawn again, and what waited for it may move to Next |
| A pull request opened for a rung | State `open`, and the Pull request cell becomes its link, in the same edit |
| A ruling was made | Record it on Info first, in the owner's words. Then check every rung that waited for it; a card it changes goes back for approval |
| The owner changed what an open pull request holds | The rung keeps its id and its pull request. Rewrite "What it does" and the card to the new scope, and say in the State sentence that it is being reworked. Do not open a second rung for the same pull request |
| A ruling added work nobody had planned | A new rung, in the lane that delivers it, `proposed`, waiting for what it needs |
| A pull request opened that is not a rung | Fold it, make it a rung, or record it as cut, with the operator; link it either way |
| A pull request conflicts, fails its checks or is in review | Only the sentence after the state changes. Review findings stay on the pull request, not on the ladder |
| A rung grew past the band | Bring a split to the operator |
| The direction changed | Reopen the lanes (step 3); never rewrite the top silently |

### What an update leaves on the page

- **The date.** The "how to read it" part says "As of" the new edition's date and what
  is merged, open and next, in one sentence.
- **What was decided, in order.** When rulings were made since the last edition, add a
  table under the table of lanes: the ruling's id as a link to Info, what was ruled in a
  line, and the rungs it changed, each with the state it is left in. An owner who rules
  ten things in a day can then see what each one did to the plan, and a rung that is
  still proposed or open does not read as settled.
- **Every row touched by a ruling, changed in the same edit.** A ruling recorded on Info
  while the row it changes still says the old thing is the commonest way a ladder goes
  wrong.
- **No stale sentence.** Read the State sentence of every open rung again; remove what
  is no longer true.
- **The counts**, worked out again.

Then tell the operator what changed on the page, as a short list of rows, and which of
the changes rest on a call of yours and not on a ruling.

**Update when something moves, not at the end of the day.** A ladder that is updated
once a day is read as a record. One that is updated as each pull request opens, merges
or changes scope is steered by.

A new edition gets the date. Nothing is removed: a rung that is no longer wanted is
`cut`, with why.

## Response format

```markdown
Situation: <new | existing> product, <create | update>
Top: <one sentence>; out: …
Output: <form> at <place>; tracker: <none | Jira, Linear or GitHub, and where>

- [ ] 1. Read: <n> decisions, <n> open pull requests, <n> branches
- [ ] 2. Top agreed
- [ ] 3. Lanes: <n> (<letters>)
- [ ] 4. Rungs: <n> (<n> pull requests, <n> experiments, <n> decisions, <n> reviews, <n> acts); folded <n>, cut <n>
- [ ] 5. waitsFor: all named, no cycle; longest path: <ids>
- [ ] 6. Approved: <n> of <n>; Now holds only approved cards
- [ ] 7. Written; edition <date>

On an update, in place of the seven lines:
- Moved: <rungs merged, opened, reworked, added, cut>
- Rulings since the last edition: <ids>, and the rungs each changed
- Rows changed: <ids>; State sentences removed as stale: <ids>

Board: Now <ids> · Next <ids> · Later <ids>
Waiting on the owner: <ruling ids>
Tracker: <n> paired, <n> proposed, differences: …
Judgment calls made without the operator: …
```

## Worked example: the adoption tracker

This continues the example of `desk-model-domains` and `desk-map-blocks`: Apps,
Components and Runs, a usages list shared by three views, and two parts kept in the
application.

**The top.** "Every app's nightly run is visible in the tracker, and a number on any
page can be traced to its evidence." Out: alerts, and apps outside the four.

**Three lanes.**

| Lane | Delivers | Rungs |
|---|---|---|
| N, the nightly run | The run and its stored results | N1, N2 |
| V, the views | The three domains' views | V1, V2, V3 |
| D, the design system | What the Blocks tab proposed | D1 |

**A card, shortened:**

> **V2 · The usages list.** Goal: one list of usages, filtered by the address, shown on
> its own path and pre-filtered on a component and a folder. Brings together: the list
> on the data list pattern, its filters in the address, its two pre-filtered uses. Left
> out: the usage bar, kept in the application, which comes in V3. Waits for: `N2` (the
> stored results), `V1` (the apps list's layout). Done when: the three paths show the
> same rows for the same filter; the gates pass. Rough size: estimated 1,200 lines, no
> code yet. Open: does a folder filter match subfolders? Recommendation: yes.

**What the tutorial should bring out:**

- **Waits for names things.** An early draft had V2 "after the data is ready". Named, it
  became `N2`, and the board showed V2 could not be in Now.
- **A decision is a rung.** "Does a folder match subfolders" waits on the owner, so it is
  on Info and V2 names it.
- **Folding.** A separate "add filters to the address" rung was folded into V2: alone it
  was a 60-line pull request.
- **The board is a view.** Merging N2 moved V2 to Next without anyone editing the board.
- **One word for a state.** V1's row first said "open, two approvals, waiting for the
  design review to finish". It became `open` and "Waiting on the design review"; the
  approvals stayed on the pull request.
- **A ruling changes rows the same day.** The owner ruled that a folder matches
  subfolders. The ruling went on Info, V2's card lost its open question in the same
  edit, and the table of what was decided named the ruling and V2.
- **A tracker, if paired.** The team followed its work in GitHub, so each rung that is a
  pull request was paired with the pull request itself, and the three lanes became
  milestones. Nothing was created until the operator said so.

## Related skills

- `desk-model-domains`: the views most rungs build
- `desk-map-blocks`: the blocks a rung builds, reuses or proposes
- `specify-component` and `specify-pattern`: where a proposed block is specified before
  its rung is built
- `desk-run-studio`: where a question a rung waits for may be explored
- `desk-assemble`: gives the page its tab when the product has a desk, and holds the
  rulings rungs wait for

## Support

If this skill leads somewhere broken (a command that errors, guidance that contradicts
what the live system answers, a gap the flow cannot cover) you are not stuck:

- Raise an issue in the pragma-core repo: https://github.com/canonical/pragma-core/issues,
  with the skill name, what was run, and expected vs. actual outcome.
- Or contact the design-system team owners directly through your organization's
  professional messaging channels for assistance.
