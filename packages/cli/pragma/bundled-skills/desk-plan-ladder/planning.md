# Estimate or reconcile a plan

Suppose a two-day design decision unlocks four days of code and three days
of copy. Both are needed for a one-day review. That is ten person-days of
effort and a seven-day chain with parallel staffing, before reviewer wait.
A single contributor changes the schedule. A five-day wait for the copywriter
can move the constraint. Record the assumptions and date of an estimate.
Do not infer remaining effort from node count. A missing duration defaults
to one unit in the chart.

For a release, ask what validates the actual artifact. “Merged”, “released”
and “verified from a clean install” can be separate events.

For an existing stack, match tasks by stable ID, issue or review URL before
adding anything. Explain which PRs implement the same outcome, which work
is deferred, and where a change spans repositories. Preserve old citations.
Link a branch while it is the only evidence and prefer the durable review URL
when one exists.

If asked to mirror a tracker, establish which side owns status and which owns
scope. Read existing records and compare first. Show uncertain matches or
conflicts to the owner. Apply only authorised writes and verify the resulting
IDs. On a partial failure, reread what succeeded before retrying.
