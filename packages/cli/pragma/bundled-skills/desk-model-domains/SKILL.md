---
name: desk-model-domains
description: Model product entities, lifecycle, boundaries, paths, views and layouts. Compare how different structures support the same work.
---

# Model the domain

Read the brief and relevant evidence first. Recommend a direction, explain why
and ask which design preferences or constraints should override it. Adapt the
example below to the brief. **Wait for a reply before designing or editing.**
One check-in can cover several skills. Proceed directly only on choices the
author already approved or explicitly delegated. Revisit new decisions that
change the agreed direction.

> I’d separate a release from the runs that produced it so a failed run can be inspected later. What distinctions matter to your team, and which paths are already fixed?

## Discover boundaries

Bring candidate nouns and verbs from the product, its users, existing code and
`desk-model-language` when available. Ask for a counterexample. Can two
releases share a run? Can a run survive a deleted release? What changes
independently, and which facts have to stay true?

Look for identity, ownership, cardinality, state changes and exceptions. Two
similar entities may be states of one object. One word may hide two different
lifecycles. A domain can cut across several screens and roles. Keep ambiguity
visible and feed vocabulary changes back to Language.

## Test a model against work

Walk a representative journey. At each step ask what the person knows, what
they need to find and what they can decide. Give facts a clear home. A run's
commit belongs with the run even if a release summarises it. Reuse a view when
the same question arises in several places. Check whether a deeper path
supports bookmarking, going back and switching objects.

When comparing structures, [a navigation cost example](comparison.md) can
help explain friction. A small decision may only need a sketch. A layout
describes the regions and their scrolling behaviour. Defer drawing every
control until it helps settle the structure.

## Present and check

Preserve the local source and links, including existing model files. Use
`tab.json` for a new page and `desk-assemble` for optional delivery. A table
of object, question, path and view often suffices.

For layered explanations set `desk-layer-stack.layers` to ordered records such
as `{id:"run", label:"Run", description:"One attempt", down:"produces", up:"comes from"}`.
Read the relationship in both directions. Keep a plain description alongside.
For an exchange, an explicit transcript can work on its own or in the player.

```html
<desk-request-stack label="Read a run">
  <pre>Reader -> Release: Choose a run
Release -> Run: Request the result
Run --> Release: Return the recorded commit
Release --> Reader: Show the commit</pre>
</desk-request-stack>
```

Check a missing object, an interrupted operation and any paths the change
would invalidate. Surface trade-offs for the author to decide.
