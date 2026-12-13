---
name: desk-write-types
description: Design and review a library’s public types, module boundaries, checked examples and rejected calls. Use for a new contract or changes to one.
---

# Write the Types

Read the brief and relevant evidence first. Recommend a direction and ask
which design preferences or constraints should override it. Wait for a reply
before designing or editing unless the author already approved the direction
or explicitly delegated it. A shared brief can cover several skills.

> I’d start with a single consumer example and the call it must reject.
> That exposes the boundary early. Should we preserve the current package
> split or explore a different one?

Use the depth of review that fits the request. Offer the worked tutorial
when useful. The detailed method below applies to a full contract review.

Write the public surface of a library as types before any of it is built, have the owner
approve it, and build against it. The result is the types contract: one file of
declarations, with no implementation, that says every name the library exports, what each
takes and gives, what each refuses, and which package and layer it lives in.

**The contract is the cornerstone of implementation.** While this skill is active,
usually when a library or a reusable package is being designed, the approved contract
comes before the code and governs it. The code is built against it unit by unit; each
domain's types in the code are checked against it; and a change to it is brought back to
the owner as a change, never made silently in code.

**The contract governs.** Four rules hold from the first approval on:

- **The code adds no public name the contract lacks.** A test lists what each entry of the
  built package exports and compares it with the contract's names.
- **A sweep compares the code with the declaration.** It reports every difference in a
  written list; each one is repaired, owed by a named unit, or brought to the owner.
- **The examples and the refusals are the contract's tests.** The examples must check, and
  every wrong program must fail at its own line, for the reason it states.
- **A writing is approved by name before building starts.** Later writings carry the
  rulings given since, and do not reopen that approval.

In a fresh session, orient first:

```bash
pragma capabilities
pragma standard categories                       # code, packaging, tsdoc and testing hold the rules for types
pragma standard lookup cs:code.types.file        # each domain's types in a types.ts
pragma standard lookup cs:packaging.export.barrel
```

The design-system graph holds no library's types. This skill reads the product's desk, if
there is one, and writes a contract, its checks, a small data file and a page.

## Working mode: assistant to a design authority

Most of the time this skill runs with an operator: the owner of the library, or whoever
answers for its surface. They are the authority. You are the assistant whose job is to
make them successful:

- Say which step comes next and why.
- Do the legwork yourself. Draft the layout, write the declarations, the examples and the
  wrong programs, run the checker, measure, sweep the code.
- Bring each decision as a recommendation plus a question, never as a fait accompli. Ask
  about one concrete name or group at a time, and say what each option would cost an
  author who writes against it.

Full autonomy is the exception. Run the whole flow alone only when explicitly asked to.
Then no writing is approved: run to the end, mark every group `open`, and list each
judgment call in the final report.

Decision gates. Pause at each and resolve it WITH the operator:

1. Create or update, whenever the signs leave any doubt.
2. The package layout: the packages, their layers and entries, and which way each
   dependency points.
3. Every name that is cut, renamed or added, and every second way of doing one thing.
4. Each group of the review.
5. What the core checks and what it leaves to whoever uses it.
6. The approval of a writing, by name.

## When to Use

- A library or a reusable package is being designed, and others will build on its surface
- Any architecture whose public surface others build on: a set of packages, a plugin
  contract, the boundary between two teams or two sessions
- Code exists and nobody can say which of its exports are meant, or the code and its
  design disagree
- A rewrite is planned, and its surface must be settled before the units are built

## When NOT to Use

- An application that nobody imports: its structure is its domains and views, which
  `desk-model-domains` decides
- A wire schema between a front and an API, when one already exists and is the boundary:
  keep the schema as the contract, and use this method's rules on it (one source, checked
  examples, changes brought back as changes)
- Ordering the build: `desk-plan-ladder` does that, and its units each own a slice of this
  contract
- A question with several plausible shapes that needs exploring before anyone can choose:
  `desk-run-studio`, or a trial on a copy of the contract

## Read the situation: new or existing, create or update

Work out three things before step 1, and say what you took them to be in one line.

- **Is there a contract already?** One exists where a declarations file (a `.d.ts`, or the
  language's equivalent) opens with a head that numbers its writing. Code alone is not a
  contract: its exports are a first draft to sweep, not an approval.
- **Is there code?** Then the first writing is read off the code, and the sweep (step 8)
  runs from the start.
- **Is there a desk?** Read Info, Language, Domain, Settings and Plan where
  available. Follow the existing navigation and the author's preferences.
  For a new Types page, use `tab.json` as a starting point. Add a link from
  Info and a `navigationItems` entry in `desk.js` or a native navigation link.
  Keep the state visible and record approved decisions on Info. A standalone
  contract also works.

**When in doubt about create or update, ask. Never guess, and never change an approved
writing on a guess.**

## Asked about the skill: methodology and outcomes first

Asked what this skill does, give the method and the outcome before the list of steps:

> It writes your library's public surface as types before the code, and makes that file
> the contract the code is built against. Examples that must type-check and wrong programs
> that must fail prove what it promises; its packages and layers are found by making every
> dependency point one way; you go through it group by group and approve it by name. You
> end with one file that decides what each unit of the build must hold, and a check that
> tells you when the code drifts from it.

## What a contract is made of

### The file and its head

One file of declarations, in modules by entry, that implements nothing. It exists so the
examples beside it check. It is written in numbered **writings**, and its head logs each
one, newest first:

```text
// Fourth writing, <date>, after rulings <first> to <last>. Each change, one line each:
//  - <what changed> (<ruling>);
// Kept, where cuts were proposed: <name> (<ruling>); …
// New refusals in refusals.ts: <what is now refused> (<ruling>); …
// Owed, because a ruling decides it and the types cannot hold it, or the form is not ruled:
//  - <what> (<ruling>); <for which release or unit>
// Third writing, <date>, …
```

- **Each change is one line, with the ruling it follows.** Every block in the file names
  the rulings it rests on too, so a reader can trace any line to a decision.
- **Kept** records the cuts that were proposed and refused, so they are not proposed again.
- **Owed** lists what is ruled but the types cannot hold (a check made at run time only) or
  what is not yet ruled. It is short, and each item says who settles it.
- **Every name is a placeholder** until the owner approves the list. Renames are gathered
  into one names proposal, old and new side by side, ruled as a whole.

### Examples that must check

A handful of short programs, each the code a newcomer would write for one need, in the
order a tutorial would teach them. They import only from the public entries. They are the
first readers of the contract: a name no example can use comfortably is a name to rethink.

Keep a table of every runtime name of the main entry with the examples (or tutorial steps)
that use it. A name used nowhere is reported, not failed: the examples test use, not the
extent of the surface. If a tutorial shows the examples, copy its code blocks from the
checked files by a script, so the tutorial cannot drift from what checks.

### Refusals: wrong programs that must fail

One file of wrong programs, one per refusal the types claim, each under an expect-error
marker that names the ruling it holds. The file checks only while every one of them is
refused. Then **probe it**: strip the markers in a copy, check again, and confirm that each
wrong program fails at its own line, for the reason its comment states, and that nothing
else fails. A marker that holds for the wrong reason proves nothing.

```ts
// @ts-expect-error J.12: a refusal code outside the closed list
const r: Refusal = { kind: "refused", code: "queueBusy" };
```

```bash
sed 's#^\s*// @ts-expect-error.*$##' refusals.ts > probe/refusals.ts   # one marker per line, above its case
tsc -p probe --noEmit --pretty false | cut -d'(' -f2 | cut -d, -f1 | sort -n | uniq
```

Compare the lines that fail with the lines of the cases. A refusal the types cannot make
is made at load or at run time; it goes in the head's owed list, not here.

### Closed unions, taken from the code

Every set of codes (reasons a call is refused, kinds of result, names of errors) is a
closed union of string literals. Never `string & {}`, and never open text "for later". Where
code exists, sweep it for every code it actually produces, and close the union on that
list; a code the code makes and the union lacks is a difference, not an extension.

Results are told apart by one key, `kind`, everywhere. Misuse of the surface is thrown, and
each thrown error carries a stable `name`, which says what refused, and a `code`, which
says why; everything else is a result told by kind.

### Packages, layers and entries

The layout is found by one rule: **dependencies point one way.**

- **Inside a package, layers.** The core holds the concepts and depends on nothing of the
  library. Then, for example, the store, which depends on the core; then the runner, which
  depends on both. Each layer is a sub-path entry (`lib/core`, `lib/store`, `lib/runner`).
- **One install, one import.** The package's main entry is a barrel that re-exports the
  layers and holds nothing of its own, so a first program needs one import. Test support
  stays apart, in a `testing` entry marked experimental.
- **Outside, traits.** Optional capabilities are packages of their own that depend on the
  library, never the reverse. The library names nothing of them.
- **Whoever declares ships.** The package that declares a thing ships its implementation:
  a trait that declares an operation ships the code that performs it, and the application
  hands that code in.
- **When a lower part needs a higher part, the thing moves.** No bridge, extra entry or
  extra package is built to reach upward. If the core needs something the runner holds,
  it belongs in the core, or the core does not need it.

The repository's packaging standards decide the folders (`pragma standard lookup
cs:packaging.library.structure`); the layout above decides the entries. Settle the layout
first, before any unit is built: it moves every path.

### Groups

The file is cut into groups, each a domain of the code: plain data, records, the queue,
the store, and so on. A group lives in one entry, is built by one unit of the ladder, and
in the build becomes one domain folder with its own types file. Each group's text opens
with a comment naming its theme and the rulings it follows.

### The stored form

If the library writes anything that outlives a process (records on disk, messages on a
wire), its layout is a document kept in step with the types: a stored field has the
type's name, and a change to one is made to both in the same writing. Approve them
together, by name.

### Principles

Rules the owner gives on the way, in their own words, each with what it decides and where
it was said. They decide cases that have not come up yet, and every group is judged
against them before it reaches the owner. Five came up in practice, and most libraries
will meet them:

| Principle | What it decides |
|---|---|
| Maximal type safety | Cut names, options and second ways to do one thing; never cut a check the types make. Where the code lacks a check the contract has, that is work owed, not a candidate to cut |
| A small surface | Names, options, second ways, and what is described but not built, are cut. What waits for a later release leaves this one |
| Dependencies point one way | As above: whoever declares ships; the thing moves, no bridge is built |
| The core checks; the user decides | The core holds what can be checked mechanically, and no policy. Whom to trust, how often to save, what to allow: each is an argument from whoever opens or runs it |
| The code standards are paramount | Where a ruling and a standard disagree, the standard holds, and the case goes to the owner |

## The output

```text
<lib>.d.ts        the contract: one file of declarations, by entry, with its head
examples/*.ts     the programs that must check
refusals.ts       the wrong programs that must fail
tsconfig.json     strict, with library checks on, so the declarations themselves are checked
types.json        the facts the Types tab and a graph are drawn from
types.html        the page: the layout, the groups, the writings, the principles
```

`types.json` follows `types.schema.json`, in this skill's folder. `types.example.html` is a
complete Types tab on the worked example: start the page from it. It reads `types.json`
from its own folder, or the same JSON in its data block when the page must stand alone.
The JSON file stays the source: copy it into the block whole, never edit the block by hand.

```json
{
  "name": "", "contract": "", "writing": 0, "approved": { "writing": 0, "date": "", "ruling": "" },
  "entries": [{ "id": "lib/core", "package": "lib", "layer": "core", "dependsOn": [] }],
  "groups": [{ "id": "", "title": "", "entry": "", "unit": "", "domain": "", "state": "open", "decided": [""] }],
  "names": [{ "name": "", "kind": "function", "group": "", "state": "approved", "from": "" }],
  "unions": [{ "name": "", "group": "", "members": [""], "from": "" }],
  "examples": [{ "file": "", "need": "", "uses": [""] }],
  "refusals": { "file": "refusals.ts", "count": 0, "probed": "" },
  "writings": [{ "n": 0, "date": "", "after": "", "changes": 0, "owed": [""],
                 "cost": { "types": 0, "instantiations": 0, "checkMs": 0 } }],
  "principles": [{ "id": "", "words": "", "decides": "", "from": "" }],
  "differences": [{ "group": "", "code": "", "contract": "", "next": "" }]
}
```

Each fact is stored once. A name's home is its group, and the group's entry; what a barrel
re-exports is worked out from `dependsOn` and never listed. A cut name stays in `names`
with state `cut` and its ruling, so it is not proposed again and its refusal can be
written.

Where the output is committed, that repository's rules and the `git` standards apply
(`pragma standard categories` lists the current set).

## The eight steps

### 1. Read what is decided, and who writes against it

Read the desk: the Domain model's domains and words, the settings, the ladder, the rulings
on Info. List who writes code against the library (a newcomer, an author of a store, an
author of a trait) and the first program each would write. Those programs are the first
examples, drafted in prose now and in code at step 4.

Ask the operator for the words. One word names one thing: if a word already names two
things in the design's own papers, settle it now (see "One word, one thing" below).

Outcome gate: **the authors and their first programs are listed; every word the surface
will use has one meaning.**

### 2. The package layout

Draft the packages, their layers and entries, and every dependency between them. Draw it
as a graph and check that it has no cycle and that every edge points inward, toward the
core. For each thing that sits awkwardly, ask which package declares it: that one ships
it. Bring the layout to the operator before writing a name.

Outcome gate: **the operator agreed the layout; the graph of entries is acyclic and points
one way; the barrel and the testing entry are named.**

### 3. The first writing

Write the declarations, group by group, in the entry each belongs to. For each name, write
the comment a reader needs: what it does, what it refuses, and the ruling it follows.

- **Close every union** of codes and kinds; tell every result by `kind`.
- **Make wrong programs fail where they are written.** A value only the library may make
  carries a private mark, so one written by hand does not check. A function an author
  passes in is declared as a property, not a method, so its parameter types are checked
  strictly. A type the author must write is asked for, and not inferred into something
  loose.
- **Declare nothing that will not be built** in this release. It goes to the owed list.
- **Mark what is experimental** with the `@experimental` tag (`pragma standard lookup
  cs:code.api.stability`).

Start the head with "First writing" and its date.

Outcome gate: **every group is written in its entry; no union is open; the head names the
writing.**

### 4. Examples and refusals

Write the examples from step 1, importing from the public entries only. Write a refusal
for every check the types claim. Run the checker on both, then probe the refusals. Write
the table of names and the examples that use them.

Outcome gate: **the examples check with library checks on; every refusal fails at its own
line for its stated reason; every runtime name of the main entry is used by an example or
reported.**

### 5. Measure what checking costs

Run the checker with its diagnostics, on the examples alone (refusals set aside), and
record the counts in the writing:

```bash
tsc -p . --noEmit --extendedDiagnostics | grep -E '^(Types|Instantiations|Check time)'
```

Measure again at every writing, and before taking any new technique of the type system.
Try techniques on a copy of the file, and take only those that refuse a wrong program
with a message an author can act on, at no changed line in the examples. Record what was
tried and left out, with the measured reason.

Outcome gate: **the writing records its types, instantiations and check time; every
technique taken or left out has its measured reason.**

### 6. Review, group by group, with the owner

Go through the groups in the order of the file. For each group, show: its names, its
approved text, what to look at (a field with four ways to say one thing, a helper type
that need not be public, a trick that works), what the code still owes it, and a
recommendation per point. Record what the owner decides, in their words, as rulings, and
the group's state. When a principle is said on the way, record it at once.

Late groups that only a later unit builds may be **held as approved**, with the cuts of
the day applied, and gone through name by name when their unit comes. A change to a held
group is brought back as a change.

Then write the summary of the review: what was cut or moved out, what changed, what was
kept where a cut was proposed.

Outcome gate: **every group is gone through or held as approved; every decision is a
ruling; the principles are recorded in the owner's words.**

### 7. The next writing, and the approval

Write the next writing with the review's rulings, one line each, with its new refusals and
its owed list, and measure again. Bring it, with the stored form if there is one, to the
owner for approval by name. From then on, a writing carries the rulings given since, and
says so.

Outcome gate: **the owner approved a writing by name; the Types tab says which.**

### 8. Hand on, and keep in step

- **To the ladder.** Each unit of the ladder owns a slice of the contract: the groups it
  builds. The first unit is the package layout, before any other is rebuilt. The types
  unit builds a types file per domain, as the code standards ask, and a check that holds
  them to the approved file, which stays the one source.
- **The entries test.** A test lists the exports of each built entry and compares them
  with the contract: nothing public that the contract lacks.
- **The sweep.** Compare the code with the declaration, name by name and code by code, and
  write every difference in a list with what happens next: repaired, owed by a named unit,
  or brought to the owner. Run it after every writing and before each unit merges.
- **The refusals in the code.** Each unit carries the refusals of its groups into its
  type tests; those whose subject is not yet built are listed with why.

Outcome gate: **every group names the unit that builds it; the sweep's list is written;
the entries test exists, or is the first unit's work.**

## Lessons that hold beyond one library

**One word, one thing.** A word that names several things makes every page ambiguous. When
"worker" names the library's job runner, a browser's worker thread and a pool's process,
keep one for the library and write the others in full. A function is named for what it
makes: a function that makes a producer is `createProducer`, not `createClient`.

**Met by composition needs an example.** When a need is met by combining existing pieces,
and no new name, say so, and owe a tested example of the composition. Readers look for a
call; without a recipe they ask for a new one. Keep an index from need ("take back a job",
"why did this run") to the call or the composition that meets it.

**The core checks, the user decides.** When a question is "should the core do this", ask
whether it is a check anyone can repeat mechanically, or a choice. A choice is an argument
of whoever opens or runs the library, and has a default.

**A boundary between sessions or teams is one file.** Where two sessions or two teams
build on one surface (a types file, a schema), there is one copy to read, never edited by
hand in a second place, and the consumer's asks come back as small, named additions, each
at its own pull request. Data must not change the contract's shape: pin it.

**Do not bend the graph.** When a dependency starts to need an exception (a second entry
just to break a cycle, a performer placed where it is convenient), the thing is in the
wrong place. Move it, and record the reversal.

## The Types tab and the graph

The Types tab keeps facts, not drawings, as the ladder does. Its graph is drawn from
`types.json`, and it joins the desk's other graphs where they exist:

- **Entries are nodes; `dependsOn` are edges.** The page checks there is no cycle, and that
  no edge points from an inner layer to an outer one or from the library to a trait. A
  failing check is shown, not hidden.
- **Each exported name has one home**: its group, in one entry. Re-exports are derived. Two
  homes for one name is a violation, as two homes for one word is in a word list.
- **Each group names the ladder unit that builds it** (`unit`, a rung id of
  `desk-plan-ladder`), so the ladder's units each own a slice of the contract, and a
  rung's card can list the names it brings.
- **Each group names the domain it serves** (`domain`, a domain of `desk-model-domains`), so
  the domains map to packages and layers.
- **Words and settings feed names.** If the desk keeps a word list, every name's noun is a
  word in it; if it keeps a settings schema, an option of the library that a person sets
  is a setting there, with the same name.

In triples, the same facts read: an entry depends on an entry; a name has its home in a
group; a group is in an entry, is built by a unit, and serves a domain. If the desk keeps
its words or settings as RDF, write them that way beside the JSON; the JSON stays the
source. If the desk has no graph, the tab and its checks work alone.

## Running as an update

Most contracts are written many more times than once.

- **Start by finding what moved**: rulings since the last writing, a sweep of the code, a
  unit that merged, a consumer's ask. Tell the operator before changing anything.
- **A new writing** gets the next number and date, and its head lines. Nothing is removed
  from the head: earlier writings stay below.
- **A cut name stays listed**, with its ruling, and gains a refusal: the wrong program that
  uses it.
- **A rename is old and new side by side**, in the names proposal, and the sweep renames
  the code once, with the language service, one commit per kind of change.
- **A change after approval is a change**: brought to the owner, recorded as a ruling, and
  carried by the next writing.

**Say what else may now be out of date.** A changed name touches the examples, the
tutorial, the stored form, the ladder's cards, and the word list. Name them; do not change
them yourself.

## Response format

```markdown
Situation: contract <found, writing n | new>, code <found | none>, desk: <found | none>

- [ ] 1. Authors: …; first programs: <n>; words settled: <n>
- [ ] 2. Layout: <packages>, entries <list>; acyclic and one way: <yes | no>
- [ ] 3. Writing <n>: <n> groups, <n> names, <n> closed unions
- [ ] 4. Examples: <n> check; refusals: <n>, probed <date>; names used by no example: …
- [ ] 5. Cost: <types>, <instantiations>, <check time>; techniques tried: …
- [ ] 6. Review: <n> groups gone through, <n> held as approved; rulings <ids>
- [ ] 7. Approved by name: writing <n> on <date> | waiting
- [ ] 8. Units: …; sweep: <n> differences; entries test: <exists | owed by unit>

Principles recorded: …
Owed: …
Judgment calls made without the operator: …
```

## Worked example: a small job queue

A library that services use to queue jobs and run them, with a store kept in memory or on
disk, and an optional trait for jobs that run on a schedule. `types.example.html` is its
Types tab, on its data.

**The layout.** One package, `jobq`, with three layers: `jobq/core` (jobs, results,
refusals), `jobq/store` (the memory store and the store's contract), and `jobq/runner` (the
runner, performers and the runner's contract). The main entry `jobq` is a barrel over the
three. `jobq/testing` holds a seeded clock and the store's contract test. A trait,
`@jobq/trait-schedule`, depends on `jobq`.

**What the tutorial should bring out:**

- **Step 2, the graph.** The first draft let the runner perform the schedule's "wait for the
  next tick", declared in the core so the runner could reach it. The graph showed the bend:
  the core declared a thing only a trait used. The owner ruled that the trait declares the
  wait and ships its performer, which the application hands to the runner beside the
  built-in ones. The core lost a name and nothing was bridged.
- **Step 3, a closed union.** The reasons a job is refused were `string & {}`. A sweep of a
  prototype found six codes in use: `full`, `duplicate`, `closed`, `tooLarge`, `notPlain`,
  `pastDeadline`. The union was closed on them, and a refusal written for a seventh.
- **Step 4, a probe.** A refusal "a job with no type written" held, but the probe showed it
  failed for a missing import. The case was rewritten, and now fails at its line for the
  reason it states.
- **Step 6, the review.** Seven groups; five gone through, the runner's contract and test
  support held as approved. Two names were cut (`Size`, a second way to state a bound, and
  `isolation`, described but not built for this release); `createClient` became
  `createProducer`; `retryAfter` was proposed for a cut and kept. The owner said "the core
  checks, the service decides" while ruling on retries: it became a principle.
- **Step 7, the approval.** The third writing was approved by name with the record's
  layout. The fourth carried two rulings given since, and said it did not reopen the
  approval.
- **Step 8, the sweep.** Two differences: the store's members were methods in the code and
  properties in the contract; an error had a code, `queueBusy`, the contract did not list,
  and `full` already covered. Each went to the unit that builds its group.

## Related skills

- `desk-model-domains`: the domains and words that become the groups and names
- `desk-model-settings`: options a person sets, which the contract names the same way
- `desk-plan-ladder`: the units that each build a slice of the contract
- `desk-run-studio`: where a shape with several plausible answers is explored first
- `desk-assemble`: gives the contract its tab when the product has a desk

## Support

If this skill leads somewhere broken (a command that errors, guidance that contradicts
what the live system answers, a gap the flow cannot cover) you are not stuck:

- Raise an issue in the pragma-core repo: https://github.com/canonical/pragma-core/issues,
  with the skill name, what was run, and expected vs. actual outcome.
- Or contact the design-system team owners directly through your organization's
  professional messaging channels for assistance.
