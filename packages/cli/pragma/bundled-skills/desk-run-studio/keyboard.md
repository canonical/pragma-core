# Appendix: a round about the keyboard

Use this when a round has to show what a product does from the keyboard. It is an
appendix to `desk-run-studio`: the steps, the gates and the ledger are the skill's. This
file says what such a round draws, in what order, and what goes wrong.

It comes from a round that was drawn twice. The first draft compared two models of
focus and was sent back with: "I want to see everything that happens on the keyboard,
on which key." The second draft is what this file describes.

## What the operator is asking

A keyboard round answers two questions, and a reader must be able to answer both from
the page without reading prose:

1. **What can be done, and on which key?** A reference, read at rest.
2. **How does it happen?** Movement, watched one key at a time.

A round that argues about focus models and shows neither has missed the request.

## Start from what people already know

Take standard conventions as the basis before proposing anything of the product's own:
the WAI-ARIA authoring practices for each kind of widget, and what the nearest familiar
products do (a chat, a mail client, a spreadsheet, whichever the product resembles).
Deviate only where something already ruled forces it, and list every deviation in the
round, with the ruling that forces it.

Check each of these and write the answer into the round:

- **Regions and Tab.** What are the page's regions? Tab moves between them, arrows move
  inside one. Each region is one stop and remembers where it was. Give the order and
  the reason for it.
- **The sign of where the keys are.** One sign, used everywhere, and exactly one of
  them on the page at a time. Prefer a sign the product already has to a new ring or
  colour.
- **Enter, Space, Escape.** Enter does the main act of the thing aimed at. Space is
  the media key where something plays. Escape closes or lets go and does not navigate:
  going back a page is the browser's key.
- **Where typing goes.** If a typed character starts writing somewhere (as in a chat),
  no act can have a single-letter shortcut. Say so; it settles many later questions.
- **Lists and menus.** Up and down, Enter chooses, Escape closes, right opens a level,
  left goes back, typing narrows.
- **Groups of values.** A set of exclusive values is a radio group: the arrows choose
  at once. If the product would rather aim first and confirm, draw the convention and
  put the difference as a question.
- **Keys that are taken.** The browser and the system keep some (F1, the tab and
  window keys, the back keys). A product key that collides with one is a question, not
  a detail. So is a conventional key the product has given another meaning.

## What the round draws

Stills for what does not move, scenes for what does. In this order:

1. **The regions and the Tab order**, on one frame of the product at its real size.
   Name the regions beside the frame, not inside it, and write the order as one line
   under it.
2. **The one sign**, as the same moment drawn once per region. Only the place of the
   sign differs between the drawings.
3. **A keyboard per region.** For each region, a drawn keyboard on which every live
   key is labelled with what it does there, in a word or two. This is the picture that
   answers "what, on which key", and it is the one most often left out.
   - Draw it in the studio's own drawing, never as part of the product.
   - A key in ink does something. What a modifier adds is written on the same key in
     quiet ink. A key drawn faint does nothing in this region.
   - Keys that all do the same (the letters, the digits) are drawn quiet with their one
     word, so the keys that differ stand out.
   - Use one layout for every region so the eye can compare them: the same grid, the
     same key sizes, the same order of the drawings as the Tab order.
4. **The table of every key by region**: a key to a row, a region to a column, an
   empty cell where the key does nothing. It is the same facts as the keyboards, for
   the reader who searches instead of looking.
5. **How the product itself shows its keys**, when that is part of the question. Draw
   the candidates on the same frame so they can be compared, for example: the key
   beside each act always; only in the region where the keys are; only while a
   modifier is held; an entry in the product's search; a reference page. The product's
   own type and marks only: a drawn keycap belongs to the studio and to the player.
6. **What differs**, as a short list: from the convention, and from the previous draft
   if there was one.
7. **The questions**, as every round ends.

## Scenes: one pattern each, the key seen at every step

Movement is shown with `desk-animate-frames`, one scene per pattern (moving in a list,
walking a toolbar, entering and leaving a region, typing, opening a menu, and so on).

- **Every step shows the key pressed**, with its modifier, large enough to be the
  subject of the picture. A keycap in a corner is not seen.
- **No step changes the screen without a key.** If something has to change between two
  keys, it is a step of its own with its own key, or it is a fault in the scene.
- Each step says in a few words what the key did.
- Include one scene that goes round every region with Tab, and one for the reference
  page if the product has one.

**Play each scene where its still is.** Put the scene's player under the drawing it
belongs to: the scenes of a region under that region's keyboard, the Tab scene under
the regions. A list of links to another page makes the reader leave the round and
lose their place. The round's index of scenes then points into the round itself.

## A reference page in the product follows the product's rules

If the round proposes a page that lists the keys, it is a page of the product and is
drawn like one:

- on the grid of the nearest ruled page of the same kind (a page of settings, a list),
  with its columns starting where that page's columns start;
- with the product's rules for scroll: what stays when the page rolls, where a rule
  appears and where it does not, and no row cut in half at an edge;
- with the same sign of where the keys are as every other page.

A reference page drawn on a grid of its own reads as a foreign object, and the operator
will see it before anything else.

## What goes wrong

- Arguing models before showing keys. Show first; a model can be a question at the
  end.
- A keyboard drawn once for the whole product. What a key does depends on the region,
  so one drawing either lies or says nothing.
- Shortcuts invented for acts in a product where typing writes. Every letter is taken.
- Escape used to go back. It then closes a menu in one place and loses a page in
  another.
- More than one sign on the page at once (a highlighted row and a caret). If a widget
  needs two by convention, as a combo box does, name it as a question.
- Scenes that only run on a separate page. See above.
- Frames for the scenes drawn against something already ruled. Mark every frame of the
  round as proposed, and list each conflict with a ruling by its identifier.

## Questions such a round usually ends with

- Which of the ways to show the keys in the product?
- Which key opens the reference, if the conventional one is taken?
- Do the arrows choose a value at once, or aim first?
- Does the main region keep its sign while the keys are elsewhere?
- Is the Tab order right?
- Which acts have no key of their own, and is that acceptable?
