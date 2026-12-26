# The parts of the page

A suggested order. Drop a part that has nothing to say, unless its absence
would leave a doubt. “Nothing is running” is worth a line. The examples concern
an invented booking page.

| Part | What it holds | What it spares the successor |
| --- | --- | --- |
| Opening | What is true now, the first action, whether the writer is still working | Reading everything to find a start |
| Mandate | What may be done unasked and where that was granted, what needs the owner | Asking twice, or overstepping |
| Reading order | A few links, each with a reason | Reading in the order files were made |
| State | Each piece of work by revision, place and evidence | Trusting or repeating work blindly |
| Running | Jobs still going, and what to do if one never finishes | Waiting for something that died |
| Owed by the owner | Questions and approvals | Finding out late what blocks the work |
| Owed by the successor | Tasks, each with its state and next move | Guessing what done means |
| Decisions | The few that change the next action, linked. Then what is only proposed or assumed | Building on a decision nobody took |
| Traps | What happened and what to do instead | Repeating the mistake |
| Leave alone | Others' unfinished work, and leftovers with whether each can be deleted | Destroying work, or keeping rubbish |
| Out of date | Pages and records that no longer hold | Believing them |

## State

| Work | Revision | Where | Evidence | Not checked |
| --- | --- | --- | --- | --- |
| Date picker (B3) | `a1b2c3d` | Merged | Tests passed on this revision. Reviewed by the owner | Screen readers |
| Refund form (B4) | `d4e5f6a` | Pushed, in review | Tests passed on the revision before it | This revision |
| Reminder text (B5) | None | Uncommitted: `reminder.html` | The writer read it | Everything else |

When handing over a delivery, go through its acceptance list line by line: met,
met with a gap, or not met. Keep “built” apart from “delivered”, since code can
exist and still miss what was asked. For each finding left untreated, say
whether it is written down elsewhere or only here. One that is only here is
lost when the page is set aside.

## What is owed

For the owner, a question that can be answered without opening anything else:

> **Can a guest cancel on the day of the booking?** The refund form (B4) waits
> on this. I recommend yes, without a refund. Until you answer, the form
> assumes so, and changing it means editing one condition.

For the successor, a next move and what would count as met:

> **Refund form (B4), in review.** Run the tests on the latest revision, then
> answer the two review comments. Met when a guest can cancel from the
> confirmation page and the review is approved.

## Decisions, traps and settled matters

> **Easy to mistake for decided:** the calendar opens on the current month in
> every drawing. Nobody chose that.

> **Trap:** I recommended storing local times. Bookings then moved by an hour
> when the clocks changed. Store the time zone with each booking.

Include your own wrong recommendations, because the successor may find them
in older pages and follow them. Say also what was settled with care and should
stay closed without a new reason, and link to that reason.

## A prompt for a fresh agent

If the successor is a fresh agent, put a short prompt in a file beside the page
and link it. The page holds the state and evidence. The prompt holds the role,
the order of work, how much autonomy it has and the checks to run before
building. Keep each fact in one of the two and say which wins if they disagree.
