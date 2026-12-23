---
name: desk-model-language
description: Explore product vocabulary, grammar, actions, gestures, keyboard bindings and visual signage. Use for terminology or affordances even before a domain model exists.
---

# Understand the language of a product

Read the brief and relevant evidence first. Recommend a direction, explain why
and ask which design preferences or constraints should override it. Adapt the
example below to the brief. **Wait for a reply before designing or editing.**
One check-in can cover several skills. Proceed directly only on choices the
author already approved or explicitly delegated. Revisit new decisions that
change the agreed direction.

> I’d start with what people mean by “remove” and how the product signals the result. Should we keep the current vocabulary, or explore different terms and signs?

## Listen for distinctions

Use the author’s vocabulary. Mark inferred terms as proposals. For example,
“Undo” might reverse the last action while “Reopen” changes a task’s state.
Check which meaning people intend before choosing a label.

Ask for a sentence someone actually says while doing the work. What do they call
the thing, what do they want to do, and how do they know it worked? Compare this
with labels, commands, shortcuts and feedback. Keep competing terms visible until
their meanings are clear. A translation, accessibility label or support ticket
can expose a distinction that the primary interface hides.

Work on the aspect requested. A glossary, a few illustrated signs, a comparison
of two verbs or a full matrix can each be a complete result.

## Grammar

Read a sentence as an action applied to a subject in a particular situation.
A noun suggests a possible entity. A verb suggests a capability. A change of
meaning or lifecycle may uncover a domain boundary worth checking with
`desk-model-domains`. A term can also describe a role, a state or a view.

- Ask which targets accept the verb, when it is available and what changes.
  Distinguish a missing action from one that is temporarily unavailable.
- Use force to group related intentions such as asking, moving or changing.
  Keep the product's own distinctions when they work better.
- Look for accidental synonyms, overloaded shortcuts, missing inverses and
  gestures with no discoverable alternative. Some operations are irreversible.
  Make their scope and consequences plain.
- Compare “complete a task”, “archive a task” and “delete a task”. Which
  remains searchable? Which can be undone? Which affects other people?

For an interactive matrix see [grammar and bindings](grammar.md).

## Signage

Collect actual marks and their contexts. What does position, weight, text,
colour, sound or motion tell someone? Look for the same signal doing different
jobs and two signals competing for the same meaning. Reserve strong emphasis
for what needs attention. Check whether the sign survives without colour,
at small sizes and when read aloud. See [visual examples](signage.md).

## Leave the result easy to edit

Follow the local desk. For a new Language page use `tab.json` and the conventions
of `desk-assemble`. Existing glossaries, signage pages or registers can stay where
they are. Link relevant examples and unresolved questions. Check a proposed
name in a real sentence, on a control and in the result of the action.
