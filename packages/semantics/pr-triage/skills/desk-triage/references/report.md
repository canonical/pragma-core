# Decision report contract

Keep one Markdown inventory (or an equivalent structured record) per observation
time. The HTML report is a view of that record, not a separate source of facts.
The inventory and deep reviews can have different coverage.

| Level | Record |
| --- | --- |
| Run | Repository scope, observation time, source, limits, inventory and research coverage |
| Topic | Stable name, grouping rule, items in dependency order, unsorted exceptions |
| Item | Full ID, URL, kind, observed state, topic and placement reason, currentness, evidence and references |
| Decision | Recommendation and why; actual ruling and source only if confirmed |
| Follow-up | Next step, owner (confirmed or proposed), due/check-back date; explicit unknowns |
| Review | Reviewed head and base, linked issue coverage, checks, reviewer assessment, full review |

For context, the starter's illustrative issue is still open. Its draft PR may
fix it, so the report keeps the issue open and records what to check and when.
The PR remains visible even though draft status excludes it from the merge
wave; the review and the item's next step are not approval to merge it.

When creating HTML, keep the shortlist and topic summary readable without
opening the evidence. Use native `<details>` for progressive disclosure, and
point shortlist anchors at the review body inside its `<details>`. Give each
anchor a unique, stable ID. Encode pasted GitHub text as text (escape `&`, `<`,
and `>`); validate links as HTTPS URLs. Do not carry over live data, private
notes, script tags from remote content, or hard-coded repository-specific rules
from any example. Preserve empty and uncertain states instead of dropping them.
