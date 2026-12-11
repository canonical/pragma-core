# Review one pull request

Resolve a GitHub PR by URL, or by number or head branch in a known repository.
Ask when resolution is ambiguous. Use read-only lookups; if using `gh`, pass the
resolved repository explicitly. Review the diff, surrounding code, applicable
contributor guidance, issue coverage, commits, reviews, and checks. Record the
reviewed head and base SHAs or mark them unknown. Verify any claimed duplicate
or superseding change against the current base. Read only, do not run PR code.

Look for regressions and missing tests, docs, or accessibility coverage where
relevant. In a Pragma repository, use the applicable `.kb/` rules and Pragma code
standards if available; don't impose those rules on unrelated projects. Cite the
exact standard or label it general best practice. Give new-side paths and line
numbers where available. Don't claim to have tested what only CI observed.

### 1. Summary

Give the change, issue coverage, and assessment (Approve, Request Changes, or
Needs Discussion). Call out mergeability, checks, gates, and missing evidence
separately. This assessment is not a submitted GitHub review.

### 2. Issues Found

#### Critical / Blocker

#### Suggestion / Improvement

#### Nitpick

For each finding give location, rule, consequence, and concrete fix. Write
“None” for an empty severity group.

### 3. Draft Comments

Draft only actionable comments. Use a suggestion block only for an exact
replacement supported by the diff. End by stating that nothing was posted.
