---
name: adoption-a2-components
description: Swap an application's UI to Canonical design-system components one component type per PR (adoption track A2); also runs as a guided tutorial on a worked example
---

# Adoption A2 — Components

The second adoption track: replace the app's existing UI elements with design-system
components. Prerequisite: track A1 is done — styles, fonts, and icons are live, so
swapped components land on the right foundation. That includes the root context and
density classes (`class="app comfortable"` — A1's "Declare the surface" section):
component geometry reads the `--density-*` channel those classes emit, and a swap onto
a class-less root looks subtly wrong rather than broken.

## When to Use

- Track A1 is done and the app's UI elements should become design-system components
- Planning or executing a component swap PR

## When NOT to Use

- The visual foundation is not in place — run `adoption-a1-styles` first
- Migrating forms — a different programming model: `adoption-a3-forms`

(An uncovered component TYPE is not a reason to skip the track — it is a per-type
finding: see "The covered set is queried live" below.)

## Opening move: ask, or offer the tutorial

Activation is an opening, not a starting gun. Unless the first message already names
the work, ask for the starting point — as a suggestion carrying an example, not as a
form to fill in:

> To get started, point me at the app and say which component type you'd like swapped
> first — buttons, say — or let me inventory the app and suggest one.

The inventory is cheap, so no preference is a fine answer. Ask again only for what the
next step genuinely blocks on.

If the activation message already carries the starting point, do not re-ask — say what
you took it to be, and go.

Offer the tutorial in the same breath, because this track doubles as one:

> Or if you'd rather see what a swap looks like before touching your app, I can run it
> as a tutorial: I'll take a plausible example — buttons in a small React app — and
> walk you through one type from inventory to a finished PR.

Tutorial mode is the step narration below, turned up: the same outcome-path-conclusion
frame, with the reasoning behind each change made explicit. It runs on a scratch
example, not on the person's app — nothing in their repo changes unless they ask.

## Every step is narrated: outcome, path, conclusion

Every step is addressed to the person — once before it runs, once when it ends. This is
not tutorial manner. It holds in the ordinary flow too: the person is the design
authority, and they can only steer a step they saw coming. A decision gate met cold is
a decision they cannot really make.

**Open** the step with what it is FOR — the outcome it should leave behind — and how
you are about to get there. **Close** it with a sentence saying what it established and
what that means for the step after. One sentence each is enough; the failure mode is
silence, not length, and a step whose outcome looks obvious still gets its sentence
rather than a shrug.

Do:

> **Inventory first.** The outcome is a real count of what the app uses, per component
> type, so the first swap PR is chosen from evidence rather than instinct. The path is
> the greps below over `src/`, deduped with counts.
>
> …
>
> So: 43 button call sites against 6 cards — buttons are the widest swap and the
> obvious first PR, and two of those call sites use a variant the system has no
> modifier for, which is a finding to report rather than a blocker.

Don't:

> Inventory: 43 buttons, 6 cards, 3 tooltips.

Both carry the same facts. Only the first says what the step was trying to achieve and
what it settled — and only the first lets the person cut in with the thing they know
and the graph does not, which is the whole reason they are here.

## Asked about the skill: methodology and outcomes first

A question about what this skill does — what it covers, what its steps are, how it
works — is answered in that order: the METHOD it applies and the OUTCOMES it leaves
the person holding come first, the step-by-step breakdown comes after.

Two or three sentences of method is enough: what the skill treats as its object, the
discipline that makes it work, and what exists at the end that did not exist before.
The enumeration then reads as steps in service of something, rather than as a list to
be got through.

What this prevents is a table of contents standing in for an answer. A reply opening
with the step names tells someone who already knows the skill nothing new, and someone
who does not, nothing at all.

So, asked what this skill is:

> It replaces the app's UI elements with design-system components, one component type
> per PR, with the order chosen from a real inventory rather than instinct. You end
> with each swapped type sitting on A1's foundation, accessibility warnings treated as
> contract, and any type the system does not cover reported as a finding rather than
> treated as a blocker.

Then, and only then, the breakdown.

## What "migrate" means

In a one-shot migration — the person asks for the whole app in one change —
"migrate" means re-platforming the app onto pragma's structure and conventions, not
rendering the old app's look with pragma parts. The app keeps its FUNCTIONAL
behaviour: its pages, routes, data and interactions. Its layout and visual
decisions are replaced by pragma's.

For an application, the structure starts with the shell from
`@canonical/react-ds-app`: `ApplicationLayout` with `SideNavigation`, and
`ViewLayout` for each page (the package also exports `ContentLayout` and
`SidePanel`). Its router peers (`@canonical/router-core`, `@canonical/router-react`)
are optional, and `SideNavigation` takes a `LinkComponent` prop, so the app's own
router link plugs in. A custom top navigation bar, a username and logout in the
top-right corner, or a product name styled as a heading are the old app's
decisions, not features to keep: the navigation moves into `SideNavigation`, the
user and logout into its footer, and the product name into its header.

If that reading cannot be assumed, ask exactly one scope question before starting:

> Same look, or pragma conventions?

### Adopting the shell (interim)

`ApplicationLayout` takes `navigation` plus its default `children`;
`ViewLayout` takes `children` and an optional `aside`. Neither has a title or
action slot, so the page header is composed inside the view.

```tsx
import Link from "next/link";
import { Button } from "@canonical/react-ds-global";
import {
  ApplicationLayout,
  SideNavigation,
  ViewLayout,
  type LinkComponentProps,
} from "@canonical/react-ds-app";

const NextLink = ({ href, ...props }: LinkComponentProps) =>
  href === undefined ? <span {...props} /> : <Link href={href} {...props} />;

<ApplicationLayout
  navigation={
    <SideNavigation
      brand={<a href="/" aria-label="Example Product home"><img src={logo} alt="" /></a>}
      applicationName="Example Product"
      root={{ key: "main", items: [
        { key: "overview", label: "Overview", items: [
          { label: "Dashboard", url: "/dashboard", icon: "home" },
        ] },
      ] }}
      footerRoot={{ key: "account", items: [
        { label: "Ada Lovelace", icon: "user", url: "/account" },
        { label: "Log out", icon: "log-out", control: "button", onClick: logout },
      ] }}
      LinkComponent={NextLink}
      currentUrl={pathname}
    />
  }
>
  <main id="main-content">
    <ViewLayout>
      <header>
        <h1>Dashboard</h1>
        <Button importance="primary">Create project</Button>
      </header>
    </ViewLayout>
  </main>
</ApplicationLayout>
```

`LinkComponent` is `ComponentType<LinkComponentProps>` — `href`, `className`,
`children` and `aria-current`, so `next/link` needs the adapter above: it
requires `href`, and the contract carries no ref to forward. Without an `href`
(for example, on a disabled row), the adapter renders a noninteractive span.
In the Next.js App Router, compose the navigation and its callbacks inside a
Client Component. Placement: the
product mark goes in the navigation header (`brand`), the product name in
`applicationName`, and the user and logout in its footer (`footerRoot`; logout
is a `button` row); one `h1` per page goes in the page header inside
`ViewLayout`, with the actions beside it (`aside` is a detail panel or
filters, not page actions). The header currently renders `applicationName` as
an `h1`, which conflicts with the Verify rule (one `h1` per page, in the page
header; the product name is not a heading): treat that as a finding to
report, not something to work around with app CSS or by moving the name into
`brand`. Keep the page title as the `h1`.

This note is interim: the shell gets its own skill once the layout blocks
carry usage text.

## Install

```bash
bun add @canonical/react-ds-global
```

That is the universal (global) tier package. App-tier siblings, where they exist,
follow a naming convention — the mapping is convention, not a graph field:
`@canonical/<framework>-ds-global` for the `global` tier, `-ds-app` for the shared
`apps` tier, and `-ds-app-<app>` for an app-specific tier (so the `apps_lxd` tier
installs `@canonical/react-ds-app-lxd`). The `<app>` segment is the package's own
short name, not always the tier suffix (the `apps_workplace` tier's
package is `@canonical/svelte-ds-app-workplace`) — `pragma tier list` shows which tiers
exist, and the derived package name must resolve before you install it. Tiers
outside `global`/`apps*` have no package convention today: there the target package
is a decision to raise, not to derive.

```tsx
import { Button, Badge, Card, Tooltip } from "@canonical/react-ds-global";
```

Named imports; components accept the underlying element's native HTML attributes, so
existing `onClick`/`aria-*`/`data-*` plumbing carries over.

## Code standards are the gate

Every swap writes component code, and that code falls under the live code standards —
the target framework's category (`react`, `svelte`, `lit`), plus `testing` and
`storybook` where the swap touches those (take the actual set from the live output,
not from this list). Pull them BEFORE the first swap of a PR and hold the Do/Don't
pairs open while writing:

```bash
pragma standard categories                 # the live category set — never from memory
pragma standard list --category react      # swap react for the target framework
pragma standard lookup <name> --detail detailed
```

Apps follow the code standards as closely as the swap allows. Where swapped code has
to deviate from a pulled standard, record the deviation in the PR next to the
standard's name — "the old code did it this way" is a deviation to record, not a
reason to stay silent — and ideally file it as an issue, either to bring the app into
line later or to propose a change to the standard itself. The standards apply even
when the app has no pragma dependency, and they are open to contribution: a missing
or wrong standard is something to propose a change for, not to silently work around.

## Inventory first (grep, don't guess)

Build the swap list from the code, not from memory:

```bash
grep -rhoE '\bp-[a-z0-9-]+' src/ | sort | uniq -c | sort -rn   # Vanilla class inventory, deduped with counts
grep -rn 'from "@canonical/react-components"' src/             # or your current component library's import
```

Group the hits by component TYPE — all buttons, all cards, all tooltips — because the
type is the unit of work below. When you get to one type, locate its call sites with an
anchored grep:

```bash
grep -rnE '\bp-button\b' src/   # swap p-button for the type at hand
```

Anchor on the class TOKEN, not on the attribute — a `class(Name)?="…"` pattern
under-collects, missing template-literal (`` className={`p-button …`} ``), `clsx(…)`,
and single-quoted call sites.

## The covered set is queried live

Before swapping a type, confirm the design system covers it TODAY:

```bash
pragma block list            # what exists, with tiers
pragma block lookup <Name>   # anatomy, modifiers, properties (MCP: block_lookup)
```

A bare name resolves `ds:name` globally, so where several tiers carry the name the
lookup answers with EVERY one of them: the full writeups concatenated, each under its
own `## <Name>` heading with its own `- Tier:` line. They are DIFFERENT blocks —
separately authored, with different properties and different anatomies — not repeats of
one. So read every `- Tier:` line and pick the block whose tier the app actually
depends on; stopping at the first heading is how a swap gets built against another
tier's component. To address one block directly, pass its `ds:` IRI, which the lookup
accepts: `pragma block lookup ds:global.component.badge`. The bare dotted name from a
`block list` row is not a key — keep the `ds:` prefix or use the display name.

The name query
`pragma graph query "SELECT ?b WHERE { ?b ds:name ?n . FILTER(LCASE(?n) = LCASE('<Name>')) }"`
prints every tier's IRI for `pragma graph inspect <IRI>` when the list is what you want
rather than the writeups.

**Read the lookup's `### Anatomy (DSL)` section for the parts, not for the notation.**
It tells you which parts a block has and which are optional, which is what a swap
needs. Its style values are another matter: the anatomies are being rewritten by hand
and written back to the document, so until a block's rewrite has landed and the pack
has been rebuilt that section still carries the retired notation — slash paths like
`color/text/muted`, `stack` and `flow` as display types, and `sth` placeholders. None
of those is a token name to paste into an app stylesheet. `pragma variable lookup
<name>` is where an app finds a variable it may write, and `anatomy-author` carries the
notation in full.

**A block being in the graph does not mean the package exports it.** The graph
records what the design system has DOCUMENTED; the package ships what has been
BUILT, and the two run ahead of each other in both directions. So before you
swap a type, first ask which library implements the block and where:

```bash
pragma implementation list --library @canonical/react-ds-global --search <Name>   # MCP: implementation_list
```

The list records source files carrying an `@implements` annotation, not the
package's exports, and carries no status column. Two limits follow. A
stories-only entry can appear: `Heading` lists a source but ships no export,
because its recorded implementation is `Heading.stories.tsx`. A work-in-progress
entry is not flagged: `Announcement` lists beside the stable rows, and only the
`_work_in_progress/` segment in its source path tells you it is one.

A row is not an export, so confirm the named export in the package you
installed. The package is ESM and imports CSS, so `require()` throws
`ERR_UNKNOWN_FILE_EXTENSION` on a `.css` file; read its type declarations
instead, which are a barrel of re-exports:

```bash
grep -rn "export[^;]*\b<Name>\b" node_modules/@canonical/react-ds-global/dist/types
```

Read a match by its path, not by its count. A match means the name is
exported; the folder in the matching path says from which bucket:
`lib/component/`, `lib/group/`, `lib/pattern/` and `lib/subcomponent/`
are stable, while `lib/_work_in_progress/` — the same segment that flags a
list row — is the work-in-progress bucket, re-exported by the barrel beside
the stable ones. A work-in-progress export is real but can change or move
without notice: swap it in only when the team accepts that, and name the
bucket in the summary.

No match at all — `Heading` has none — means the block is documented but not
available: file the gap and leave the existing markup in place. Do not infer
availability from a Storybook story either: a story can exist for a block that
ships no implementation and no export, so a story CORROBORATES an export you
have already confirmed, and never substitutes for it.

If the name has no row and the lookup errors, the block may be a Group — `block list`/`block lookup` cover no groups; the name query above returns its IRI for `pragma graph inspect <IRI>`.
Run it before calling a type uncovered: `Cards` and `KeyboardKeys` are groups, and both
ship from the `@canonical/react-ds-global` this track installs. The export check above
applies to them exactly as it does to any other block.

Then check the component in a running Storybook — your app's own (track A1 set it up
via `@canonical/storybook-config`), your team's hosted hub, or `bun run storybook`
inside the component's package in the pragma monorepo (e.g. `packages/react/ds-global`
— the monorepo root has no such script).

> The covered set is whatever the graph answers today. Query it live — never copy its
> output into documentation, PRs, or this skill.

A gap found is a FINDING to report (and a `specify-component` candidate). A type the
system does not document at all is skipped: keep swapping the types it does cover.
When the block the element's intent needs IS documented but the package does not
ship it, fall back in order:

1. The nearest shipped sibling whose anatomy and intent match the block. For
   example, if the export check finds no `Tag`, a read-only status can use a `Chip`
   with no `onClick` or `onDismiss`, which renders a static `<span>`. Check that the
   sibling renders the state you need before adopting it.
2. Otherwise an app-local stand-in that follows the block's anatomy (`block lookup`)
   and the design-system tokens — never the old app's look.

Either fallback is still reported as a finding. Never hand-roll a lookalike
silently.

## One component type per PR

The swap unit is a component TYPE across the app — all buttons in one PR — not a page.

- Diffs stay reviewable: one decision, applied everywhere.
- Accessibility regressions stay attributable to the one swap that caused them.
- One PR reverts one decision, cleanly.

## Names and boundaries changed vs Vanilla

Do NOT assume a 1:1 mapping from Vanilla names and `p-*` classes. Boundaries moved:
what was one blob may now be a component plus subcomponents (e.g. `Accordion` with
`Accordion.Item`), and icon semantics changed to `currentColor`. The block's `ds:usage`
When-to-use / When-not-to-use guidance decides what replaces what — read it with
`pragma block lookup <Name or ds: IRI>` (MCP: `block_lookup`) — often the honest swap
is a DIFFERENT component than the old name suggests.

## Accessibility warnings are contract

The components warn in dev mode when misused — for example, an icon-only `Button`
without `aria-label`/`aria-labelledby` logs a console warning, and icons are
decorative/aria-hidden unless labelled. Treat every such warning as a FAILED acceptance
criterion of the swap PR: fix the usage, never silence the warning.

Modifier props (e.g. `anticipation="constructive"` on `Button`) take their values from
modifier families — read them live, list first:

```bash
pragma modifier list             # every family with its values
pragma modifier lookup <Family>  # one family in full — take the name from the list output
```

The families a block draws from print as the last column of its `pragma block list`
row, and in full on the block itself via `pragma graph inspect <IRI from that row>`
(the `ds:hasModifierFamily` triples). Mapping a family to code follows two rules: the
React prop IS the family name lowercased (`Anticipation` → `anticipation`), and the
prop's values are the family's values lowercased with spaces as underscores
(`In Progress` → `in_progress`) — the lookups print display casing; the code takes
the lowercase form. A family listed on the block may have no prop on the component
yet — check the component's types before writing it.

## Inputs come with their form

Standalone inputs (`TextInput`, `SelectInput`, …) carry input chrome but no spacing
of their own: the gaps between fields are owned by `Field`/`Form`, the
react-hook-form model of `adoption-a3-forms`. The standalone inputs exist for
controls that live outside a form — a filter bar, a theme picker. Placing them by
hand to build a form — stacking bare inputs in a modal or a settings panel — is the
failure mode: the fields render with no gaps, because the spacing lives in the form
system that a component swap never reaches.

So a form is not a type to swap piecemeal. In a one-shot migration forms are in
scope: run the A3 steps for each form as part of the change, and the `Field`/`Form`
frame brings the label, description, error wiring and field spacing with it. A
presentational, non-react-hook-form layout is not shipped yet — report that as a
finding rather than hand-stacking the inputs.

## Testing

A component test that imports the published packages needs setup under both runners.
Vitest externalises `node_modules`, so Node meets the components' CSS imports and fails
with `TypeError: Unknown file extension ".css"`: inline `@canonical/` in
`test.server.deps`, and add `module` to `resolve.mainFields` for
`@canonical/react-ds-app`, which publishes only that field. Jest needs
`moduleNameMapper` entries for `react-ds-app`, `react-hooks` and `ds-types`, the ESM
transform and a CSS stub. Under both, jsdom has no dialog API, so a test that opens a
`Modal` needs a `showModal`/`close` polyfill. Setup for each is in
[`@canonical/react-ds-global`'s "Testing with Jest"](https://github.com/canonical/pragma-web/blob/main/packages/react/ds-global/README.md#testing-with-jest).

## Verify per PR

- [ ] Root context and density classes present (track A1) — swapped components size
      from the `--density-*` channel, not from luck.
- [ ] Heading sizes and weights follow the tier's scale in "Foundations: Typography",
      with no app CSS overriding them; the outline is real: one `h1` per page, in
      the page header, and the product name is not a heading.
- [ ] Zero dev-console warnings from the swapped components.
- [ ] Keyboard pass on each swapped instance (focus, activation, escape where relevant).
- [ ] Visual pass against the component's Storybook stories.

## Design-conformance pass

The per-PR checklist and a green build prove that a swap renders, not that the app
conforms to the design system. A migration can clear every check above and still
carry design problems a designer finds in minutes — spacing, token use, alignment,
hierarchy. So at the END of the swap work — the last PR, or the end of a
single-change migration — run a conformance pass before hand-off.

The code half comes from the `design-auditor` skill. It audits the design system
itself, and only its Standards Audit dimension applies to an app: pull the live
code standards and read their Do/Don't pairs against the swapped code. Pull every
category the swapped code touches, not only the app's framework: css, styling,
ui-blocks, icons and testing apply to a web app whatever renders it, and the
`pragma standard categories` output names the rest.

```bash
pragma skill lookup design-auditor          # the skill in full (MCP: skill_lookup)
pragma standard categories                  # then, per applicable category:
pragma standard list --category <category>  # the app's framework AND the
                                           # tech-independent ones — css,
                                           # styling, ui-blocks, icons, ...
```

Treat each violation like any other adoption finding: fix it, or report it with the
standard's name attached.

The visual half needs eyes. Neither the auditor nor the build sees pixels. When the
run has no browser or screenshots to check against, its summary says so and lists
what a person still has to check by eye: spacing, colour and token use, alignment,
density, heading hierarchy, and focus and hover treatment. Passing type-checks,
tests and the build is never a claim of visual conformance.

## Next

Forms are their own programming model — continue with `adoption-a3-forms`.

## Support

If this skill leads somewhere broken — a command that errors, guidance that
contradicts what the live system answers, a gap the flow cannot cover — you are not
stuck:

- Raise an issue in the pragma-core repo: https://github.com/canonical/pragma-core/issues —
  include the skill name, what was run, and expected vs. actual outcome.
- Or contact the design-system team owners directly through your organization's
  professional messaging channels for assistance.
