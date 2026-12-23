# Cycles and gates

A practice for a plan that spans more than one release. Nothing in the chart
or its files requires it. Offer it with its reasons, and depart from it when
the work calls for something else.

## The shape

A gate is a milestone that says what is known when it is reached. Think of
a refuge, a hut on a mountain route. Stated guarantees about the work are
true there, for example that the design was approved, or that the result
runs and was shown. Later work starts from them, and what fails after the
gate is redone from there. A gate is there first for the people doing the
work: it tells them what they can rely on. It is passed by an approval, which
records the commit. All later work of the cycle passes through the gate.
A phase is the work between two gates. Repeat one shape for each release
cycle.

1. **Evidence and design.** Trials, measurements and design tasks, in any
   order and in parallel.
2. **The design gate.** Every earlier task leads to it. It covers the
   design and the cards of the phase after it.
3. **Phases of work**, each joined to the next by a gate. That gate covers
   the result of the phase before it and the cards of the phase after it.
4. **The result is approved, then released.** Two tasks.

Within a cycle, every task leads to a gate or follows it. A task that does
neither is work the approval did not see. A second product in the same graph
has gates of its own.

## Why each part

- **One gate in place of many decisions.** A plan made of separate pending
  decisions gives its owner a queue and its builders nothing to start. A gate
  gathers a cycle's questions, so the owner answers them together. Keep each
  question on the design task that raises it.
- **A gate blocks starting. A prerequisite blocks landing.** Code begun
  before its design is approved may be built twice. After the gate, building
  ahead of a prerequisite costs little, provided it lands after it.
- **Size a phase by what you can afford to redo.** Work that proves wrong
  is redone from the last gate. As a general recommendation, a phase of
  building holds 4 to 15 code tasks and ends in something that runs and can
  be shown. With fewer, a gate usually costs more than it protects. With
  more, too much rests on work not yet shown to run together.
- **A guarantee is a judgment or a check.** The owner, or someone the owner
  names, decides. Or a stated condition is tested, often by a machine. Where
  only checks remain, approve the gate in advance on that condition, so that
  more gates do not mean more meetings.
- **A gate records the commit that was approved.** A later change is then visible
  as a difference. A gate approved in advance, on a stated condition, stays
  closed until the condition is met. Whoever meets it passes the gate and
  records the commit then.
- **Approval comes before release.** The owner can still ask for a change
  while nothing is released.
- **An approved design changes only by amendment.** An amendment is a design
  task, marked as amending the gate, that the affected work needs. Its own
  approval records the new commit. Without that record, nothing says which
  design the build follows.

## The next cycle

Start the next cycle's design while this one is built. Let it depend on this
cycle's approved design and not on its build tasks, because the approved
design is the part that is settled. Draw one edge from this cycle's release
to the next design gate, so the next design is approved against what was
built.

Write cards for the next cycle at most. Build tasks drawn before their
design are often redrawn after it. Where the design decides how the build
is divided, the design gate approves the design alone. Writing the cards is
then a short phase with a gate of its own.

Record a task's cycle on the task and not in its ID. A task that moves to
another cycle then keeps its ID and every link to it. Name a cycle by its
version, or by its outcome with the version chosen at the release.
[Chart inputs](chart.md) says where the cycle is written.

## Dividing the work

- Divide the work into cycles by outcome, then read each prerequisite. If one
  points to a later cycle, move the task or change the division.
- Divide design by topic where topics can be designed apart. A stage that
  runs over all of them is one task.
- Take a code task's state from its pull request: under way while it is
  open, done once it is merged. A state typed from memory drifts from what
  merged. The chart does not fetch it, so copy it at each update. Type
  a state only for a task without a pull request.
- A graph may hold a design alone and end at its gate, with another graph
  doing the build. Write the build tasks in one of the two and link them
  from the other. The same work written twice drifts apart.

## Left to whoever keeps the plan

No practice is offered here. Choose, and write the choice on the plan.

- A task unfinished at a release: carry it under its ID, set it aside for
  a new task, or hold the release.
- A plan this one replaces: archive it, map its IDs, or keep both.
- Who edits the files, and whether another graph's tasks are linked or
  retyped.

This practice is young. Amend it as cycles complete.
