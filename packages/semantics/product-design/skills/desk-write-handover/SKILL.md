---
name: desk-write-handover
description: Write the handover a person or session leaves for whoever takes over, with the state of the work, what is owed and what to do first. Use when work changes hands, a session ends or an existing handover needs correcting.
---

# Write a handover

Read the brief and relevant evidence first. Recommend a direction, explain why
and ask which design preferences or constraints should override it. Adapt the
example below to the brief. **Wait for a reply before designing or editing.**
One check-in can cover several skills. Proceed directly only on choices the
author already approved or explicitly delegated. If the session may end before
a reply, write the page and put your questions on it.

> I’d hand the booking page to a fresh session, which can push branches but not release. Two questions wait on you, and I’d put them first. What else may it do without asking, and what should it leave alone?

A handover has two readers. The successor starts cold and should not have to
ask for anything already known. The owner of the work wants to see what they
owe and what is owed to them.

## Gather the state

Look again at every branch, check and running job, even those you remember.
A draft written early helps only if each revision in it is verified again at
the handover. Work moves while a page waits for approval.

Give the state by revision and say where each one lives: merged, pushed, only
local or uncommitted, with uncommitted files named. Otherwise the successor
cannot tell finished work from work that can be lost. Beside each claim put its
evidence, who checked it and what was not checked. A check holds for the
revision it ran on and no other. Without this, a builder's word passes for
a review.

Move what the successor needs out of scratch folders and out of the
conversation, because both can vanish. List anything that remains only there.

## Write for a cold start

Open with what is true now and what to do first. Then give a short reading
order, with a reason for each item. State the mandate: what the successor may
do unasked and what needs the owner. The page grants nothing itself. Link where
each permission was given, so the successor can check it there. Otherwise
whoever leaves could renew their own permissions by restating them.

Write for the repositories, machine and channels the successor can reach. Local
paths, locks and unpushed branches are useless from elsewhere. Name things in
plain words with the identifier after, as in “the date picker (B3)”. The owner
may not know the codes.

Split what is owed by who owes it. In a mixed list the owner's items go
unanswered while the successor waits. Word each open question so it can be
answered cold, with a recommendation and what is assumed until then. The owner
can reply “all as recommended but the second”, and work continues meanwhile.

Keep decided, proposed and assumed apart, and name what is easy to mistake for
decided. A recommendation otherwise hardens into a decision nobody took. Link
to the record that holds a decision and say which wins if they disagree.
A copy starts to age at once. Carry only the few decisions that change the
next action.

## Keep it short

Aim for roughly 1,000 to 1,600 words. Put the state and what is owed in tables
and keep prose for the opening. Leave out the design itself, the history and
the full text of decisions, and link to them. A handover that also serves as
status page, plan or changelog grows until nobody finds the first action.

## Give it a subtab

Make one page per handover, named by date, in a folder of their own and under
one Handovers tab. The folder keeps a growing series out of the desk's root,
where the current pages live, and the date keeps it in order. The label gives
direction and date. List the newest first and point the tab at it. One
long page of every handover is hard to read, and a page missing from the menu
goes unfound. In `navigationItems`:

```json
{
  "key": "handovers", "label": "Handovers", "mode": "drill",
  "url": "handovers/2030-03-12.html",
  "items": [
    { "label": "Design to build, 12 March", "url": "handovers/2030-03-12.html" },
    { "label": "Research to design, 2 March", "url": "handovers/2030-03-02.html" },
    { "label": "All handovers", "url": "handovers.html" }
  ]
}
```

With `drill`, opening the tab marks the newest page and shows the others.
`tab.json` suggests `handovers.html`. Keep it as a list of ordinary links, for
plain desks and readers without scripts, and link it from Info. Follow the
desk's existing arrangement if it has one. `desk-assemble` covers navigation.

## Let it rest

Freeze the page once it is taken up. It records what was known on that date.
Correct only a false statement, visibly and with the date of the correction.
Progress goes on the plan or a page of its own. So does what is owed: give each
open item a home that outlives the page, on the plan or among the open
questions, and link to it from here. It gets closed there, and nobody has to
come back to a frozen page to tick it off. A handover kept as a live log
ends up contradicting its own opening. If you go on working after writing one,
say so in its first lines, with who owns what from then.

Before it is used, ask a fresh reader to say from the page alone what they would
do first and what they may not do. Repair what they could not answer. Then open
it from disk and follow its links and the tab's.
