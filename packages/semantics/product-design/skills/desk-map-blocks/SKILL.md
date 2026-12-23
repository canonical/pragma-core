---
name: desk-map-blocks
description: Map product views to design-system layouts, patterns, components and modifiers. Check whether to reuse, adapt, propose or keep a part local.
---

# Map the building blocks

Read the brief and relevant evidence first. Recommend a direction, explain why
and ask which design preferences or constraints should override it. Adapt the
example below to the brief. **Wait for a reply before designing or editing.**
One check-in can cover several skills. Proceed directly only on choices the
author already approved or explicitly delegated. Revisit new decisions that
change the agreed direction.

> I’d check existing components and modifiers before proposing new ones. Which library, tier and product-specific conventions should I favour?

## Start with the job

Pick a real view and name the parts by their responsibility. Identify the
layout regions, recurring patterns and controls. Ask which interactions and
accessibility behaviour matter. Repeated shapes can be data rendered by one
rule. A group can describe a family without being a component to instantiate.

## Check the fit

Compare semantics, behaviour, supported states and signage with the actual
library. Look for an existing property, composition or modifier first. A
matching name can hide different classes across tiers. Confirm implementation
availability separately from design-system documentation. See [Pragma lookups](lookup.md).
If the catalogue is unavailable, state what remains unverified.

- Reuse a suitable block and note significant configuration.
- Explain the missing behaviour when proposing an extension.
- Keep a product-specific composition local unless there is evidence of
  wider reuse. A second concrete use helps justify a shared abstraction.
- Where a shared proposal is worthwhile, identify a usable local path while
  it is considered. `specify-component` and `specify-pattern` can help if
  the author wants a specification.

## Make the reasoning inspectable

For each uncertain choice, show the need, candidate, evidence, verdict and
consequence. A compact inventory or annotated frame is often enough. Preserve
existing decisions and distinguish proposed work from released capabilities.
Use `tab.json` for a new page, following `desk-assemble`.

Recheck the hardest case in a real view. A badge can carry a status through
a modifier, but it may obscure how to undo an action. Verify the interaction
and read the label without colour. On updates, compare what is now available
with earlier local exceptions.
