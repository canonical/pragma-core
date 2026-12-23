---
name: desk-model-settings
description: Model configurable behaviour, preferences, defaults, inheritance, locks and dependencies. Use to decide what users can change and who controls it.
---

# Model settings

Read the brief and relevant evidence first. Recommend a direction, explain why
and ask which design preferences or constraints should override it. Adapt the
example below to the brief. **Wait for a reply before designing or editing.**
One check-in can cover several skills. Proceed directly only on choices the
author already approved or explicitly delegated. Revisit new decisions that
change the agreed direction.

> I’d start with who owns each choice and show how defaults change across workspaces. Are any policy boundaries or existing preferences off limits?

## Find meaningful choices

Ask for a time two people needed different behaviour. What happened before
they changed the value? What would a good default do? A preference may hide
a design issue, or it may be essential to accessibility or policy. Distinguish
a persistent preference from temporary view state and a one-off command.

## Describe the effective value

For a simple choice show the owner, options, initial value, effect and where
it changes. For a layered system trace how the effective value is resolved.
Keep the local schema and identifiers if they exist. Helpful fields include

- `holder` and `in` for ownership and grouping, such as a person or workspace.
- `takes` and `default` for valid values, units, limits and initial behaviour.
- `fallsBackTo` for a live inherited value. `startsFrom` for a copy at creation.
- `needs` for prerequisites and `lockedBy` for enforced policy.
- `shownIn` for the places where someone can discover or change the value.

A board may copy its initial visibility once, while a digest continues to use
the workspace schedule until someone overrides it. Ask what Reset should
restore. Distinguish an explicit false, an empty value and no override.

## Check the consequences

Walk creation, override, upstream change, lock, unlock and reset where relevant.
Look for cycles, invalid combinations, a default that depends on missing data,
or a setting with no visible effect. Explain precedence where the user acts.

A small table or worked example can be enough. Follow `desk-assemble` and use
`tab.json` for a new page. Link related decisions, controls and affected views
without adding a separate settings system to the desk.
