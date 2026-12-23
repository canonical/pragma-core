# CSS Standards

Standards for css development.

## Scroll-driven animations without JavaScript

**Identifier:** `cs:css.animation.scroll_timeline`

Use scroll-driven animations (`animation-timeline`, `scroll()`, `view()`) instead of scroll-event-driven animation logic. JavaScript scroll animations may be layered on as fallback when needed. See `cs:ui_blocks.principles.scripting_progressive_enhancement`.

### Do

Bind animation progress to scroll with CSS.
```css
.progress {
  animation: fill linear;
  animation-timeline: scroll(block);
}

@keyframes fill {
  from { scale: 0 1; }
  to { scale: 1 1; }
}
```

### Don't

Drive scroll-linked motion only from JavaScript when scroll-driven CSS can express it.
```javascript
window.addEventListener('scroll', () => {
  progress.style.transform = `scaleX(${window.scrollY / 600})`;
});
```

---

## Entry transitions with @starting-style

**Identifier:** `cs:css.animation.starting_style`

Use `@starting-style` for entry transitions when an element is inserted or toggled into view, especially for popovers and dialogs. JavaScript may be layered on as a fallback around the same declarative CSS for unsupported browsers.

### Do

Define the starting state in CSS for entry transitions.
```css
[popover] {
  opacity: 0;
  transition: all 0.3s allow-discrete;

  &:popover-open {
    opacity: 1;
  }
}

@starting-style {
  [popover]:popover-open {
    opacity: 0;
  }
}
```

### Don't

Drive entry animations only from JavaScript when `@starting-style` can be used.
```javascript
const popover = document.querySelector('[popover]');
popover.addEventListener('toggle', (e) => {
  if (e.newState === "open") {
    popover.classList.add('animate-in');
    popover.classList.remove('animate-out');
  } else {
    popover.classList.remove('animate-in');
    popover.classList.add('animate-out');
  }
})
```

---

## One owner per element

**Identifier:** `cs:css.coexistence.territories`

On mixed Vanilla + Pragma pages, load `@canonical/styles-vanilla-adapter` instead of `@canonical/styles`, and give every element one owner: `.ds` subtrees belong to Pragma (never put `p-*`/`u-*`/`l-*`/`is-*` classes on or inside `.ds`, and never put `ds` on `<html>`), while everything outside belongs to Vanilla. Wrap `.ds` roots inside Vanilla layout containers, mark layouts holding Vanilla children `ds-permeable`, let Vanilla's theme class drive both systems, and adopt inside-out.

### Do

Separate territories cleanly, wrap `.ds` roots inside Vanilla containers, and mark mixed layout roots `ds-permeable`
```html
<body class="is-dark">
  <div class="row"><div class="col-6"><div class="ds card">…</div></div></div>
  <div class="ds grid ds-permeable">
    <div class="col-6 p-card">…Vanilla…</div>
    <div class="ds card">…Pragma…</div>
  </div>
</body>
```

### Don't

Mix Vanilla and `.ds` classes on one element, nest Vanilla inside `.ds`, or put `ds` on `<html>`
```html
<!-- Bad: mixed owners on one element, and Vanilla nested inside .ds -->
<div class="ds card p-card--highlighted">
  <form class="p-form">…</form>
</div>
```

---

## Scope styles to the root class

**Identifier:** `cs:css.component.encapsulation`

Component styles must be encapsulated using the component's root class as a boundary. All internal element styles must be scoped to the component's namespace.

### Do

Scope internal element styles using the component's namespace.
```css
.ds.button {
  /* Component root styles */
  
  & > .icon {
    /* Internal element styles */
    margin-right: var(--button-icon-spacing);
  }
}
```

### Don't

Don't style internal elements without the component namespace.
```css
/* Bad: Internal element not scoped to component */
.icon {
  margin-right: var(--button-icon-spacing);
}
```

---

## Components own the box of their natives

**Identifier:** `cs:css.component.native_box`

Components that render native elements must declare their box model in CSS using tokens rather than relying on browser defaults or HTML attributes: set `margin: 0`, padding, width policy, and `::placeholder` on form controls (`input`, `button`, `select`, `textarea`); size replaced elements (`img`, `video`, `iframe`, `canvas`) and pad table cells in CSS so they render identically across browsers and Vanilla coexistence boundaries.

### Do

Declare margin, padding, sizing, and placeholder styles for native elements in CSS
```css
@layer ds.components.global {
  .ds.input > input { margin: 0; padding: var(--input-padding); inline-size: 100%; }
  .ds.avatar > img { inline-size: var(--avatar-size); block-size: var(--avatar-size); }
  .ds.table :is(th, td) { padding: var(--table-cell-padding); }
}
```

### Don't

Decorate a native element while leaving its box or sizing to browser defaults or HTML attributes
```css
@layer ds.components.global {
  /* Bad: omits margin, padding, width, and placeholder */
  .ds.input > input { border: 1px solid var(--input-border-color); }
  /* Bad: relies on HTML width/height attributes, which coexistence reverts */
  .ds.avatar > img { border-radius: 50%; }
}
```

---

## State attributes and modifier classes

**Identifier:** `cs:css.component.states`

Native states use attribute selectors and custom states use modifier classes. Except: a transient interaction state, a value from a closed set the data supplies, and `data-hydrated`, present once the root's script runs, are `data-*` attributes on the root.

### Do

Select native states by attribute, and the admitted states by `data-*` on the root
```css
.ds.button[disabled] { opacity: var(--disabled-opacity); }
.ds.data-table-resize-handle[data-mode="placing"] { cursor: col-resize; }
.ds.load-status[data-status="failed"] { /* ... */ }
.ds.pager[data-hydrated] > .submit { display: none; }
```

### Don't

Use a class for a native state, `data-*` for a variant, or a state on a part
```css
.ds.button.disabled { /* ... */ }
.ds.button[data-importance="primary"] { /* ... */ }
.ds.data-table-resize-handle > .strip[data-mode="placing"] { /* ... */ }
```

---

## No !important

**Identifier:** `cs:css.declarations.important`

Never use `!important`. Important declarations reverse cascade layer order—causing the lowest layer to beat every layer above it—so fix conflicts by placing rules in the right layer (`cs:css.layers.order`). Except: the Vanilla adapter's counters in `@layer vanilla.escapes` answering Vanilla's own `!important` rules.

### Do

Resolve precedence with the right cascade layer instead of `!important`
```css
@layer ds.components.apps {
  .ds.button.primary { background: var(--button-primary-background); }
}
```

### Don't

Use `!important`, which inverts layer precedence
```css
/* Bad: normalize !important outranks ds.components and app */
@layer normalize {
  .ds.button { background: var(--button-primary-background) !important; }
}
```

---

## No package-level resets

**Identifier:** `cs:css.declarations.package_reset`

Component packages must never reset elements they do not own (such as `*` or bare `ul, ol`). Layers arbitrate precedence, not selector reach, so a reset in a higher tier layer wipes styles from lower-tier components across the whole page. Style only your own `.ds` components, or target a specific lower-tier `.ds` component explicitly.

### Do

Scope box and spacing rules to your own components (or an explicitly named override)
```css
@layer ds.components.apps {
  .ds.data-grid { margin: 0; }
  .ds.button { padding: var(--data-grid-button-padding); }
}
```

### Don't

Ship universal or bare-element resets inside a component tier layer
```css
@layer ds.components.apps {
  /* Bad: flattens padding on every global-tier component on the page */
  * { margin: 0; padding: 0; }
  ul, ol { margin: 0; padding: 0; }
}
```

---

## Component styles in ds.components

**Identifier:** `cs:css.layers.components`

Wrap each component stylesheet in its flat tier layer (`ds.components.global`, `ds.components.apps`, etc., using tier IDs—not context classes like `app`/`docs`). Sub-tier packages declare their flat layer first (`@layer ds.components.apps-lxd;`) so it appends above second-level tiers. Never write directly into `ds.components`, nest sub-tier names (`ds.components.apps.lxd`), or escalate specificity across tiers.

### Do

Wrap component sheets in their flat tier layer; declare sub-tier layers in the package CSS entry
```css
/* Sub-tier entry */
@layer ds.components.apps-lxd;
@import url("./Button/styles.css");

/* Component sheet */
@layer ds.components.apps-lxd {
  .ds.button { padding: var(--button-padding); }
}
```

### Don't

Write directly into `ds.components`, nest sub-tier layers, or escalate selectors across tiers
```css
/* Bad: parent layer outranks its own nested sublayers */
@layer ds.components { .ds.button { padding: 0; } }
@layer ds.components.apps.lxd { .ds.button { padding: 4px; } }
```

---

## Every rule in a named layer

**Identifier:** `cs:css.layers.membership`

Wrap every stylesheet rule—including `@keyframes` and `@property`—in a named `@layer` so unlayered rules never outrank the layer order (`cs:css.layers.order`). Layer uneditable vendor stylesheets at import (`@import url("…") layer(lib)`). Except: `@font-face`, shadow-DOM Lit stylesheets, and `@canonical/styles-debug` overlays stay unlayered.

### Do

Place vendor CSS in `lib`, application CSS in `app`, and `@keyframes` beside their layered rules
```css
@import url("@canonical/styles");
@import url("./vendor/table.css") layer(lib);
@layer app {
  .report-summary { padding: var(--spacing-vertical-medium); }
}
```

### Don't

Leave style rules unlayered, where they override every layered rule regardless of specificity
```css
/* Bad: unlayered rule beats every @layer rule */
.report-summary { padding: 0; }
```

---

## One layer statement, first

**Identifier:** `cs:css.layers.order`

Declare the full layer order once, first, via `@canonical/styles/layers.css`: `normalize, ds.tokens, ds.reset, ds.typography, ds.modifiers, ds.surfaces, ds.states, ds.components, ds.components.global, ds.components.sites, ds.components.documentation, ds.components.stores, ds.components.apps, lib, app` (or the Vanilla adapter's superset on mixed pages). Applications import `@canonical/styles` before any component and write in `@layer app`; never open new top-level layers or attempt to reorder later.

### Do

Import `@canonical/styles` first in the app entry, then author app CSS in `@layer app`
```typescript
// src/client/entry.tsx — styles before any component import
import "./styles/index.css"; // @import url("@canonical/styles") first
import { App } from "./App.js";
```

### Don't

Import components before the layer order, invent top-level layers, or try to reorder later
```css
/* Bad: custom top-level layer and futile reorder statement */
@layer vendor { .chart { color: var(--color-text); } }
@layer ds.components, ds.tokens;
```

---

## Element layers plain; the adapter confines them

**Identifier:** `cs:css.layers.scope`

Write `normalize`, `ds.reset`, and `ds.typography` plain in `@canonical/styles` using ordinary element selectors—no `@scope` and no root marker class. Keep `@scope (.ds) to (:scope.ds-permeable > *, .ds-permeable > *)` confinement strictly inside `@canonical/styles-vanilla-adapter`'s test-synced copy so only mixed Vanilla pages pay `@scope`'s browser floor.

### Do

Keep `@canonical/styles` element rules plain; confine only inside the Vanilla adapter
```css
/* packages/styles/main/src/reset.css */
@layer ds.reset {
  :where(html:not(pre, code, kbd, samp)) {
    font-family: var(--typography-text-primary-font-family);
  }
}
```

### Don't

Add `@scope` or a root `.ds` switch to `@canonical/styles` itself
```css
/* Bad: forces @scope or a root .ds switch on pure Pragma pages */
@layer ds.reset {
  html.ds :where(*) { box-sizing: border-box; }
}
```

---

## Container queries over ResizeObserver

**Identifier:** `cs:css.media.container_queries`

Use container queries (`container-type` and `@container`) for responsive styling based on a containing element's size. Use `ResizeObserver` only when container queries cannot express the condition, such as changes to content-driven rendered height.

### Do

Use a query container and adapt styles with @container rules.
```css
.card-grid {
  container-type: inline-size;
}

@container (min-width: 40rem) {
  .card { grid-template-columns: 1fr 1fr; }
}
```

### Don't

Use ResizeObserver for width-based layout changes that container queries can express.
```javascript
const ro = new ResizeObserver(([entry]) => {
  card.classList.toggle('wide', entry.contentRect.width >= 640);
});
ro.observe(card);
```

---

## Guard hydration flash with scripting

**Identifier:** `cs:css.media.scripting`

Use `@media (scripting: enabled)` to reveal controls that require JavaScript, and `@media (scripting: none)` to hide JS-only controls (such as an action-only menu trigger). Never hide the no-JS fallback with a media query—hide it only once `[data-hydrated]` is set.

### Do

Toggle JS-only controls with `scripting` media queries, and hide the no-JS fallback on `[data-hydrated]`
```css
.ds.pager > .select, .ds.pager[data-hydrated] > .submit { display: none; }
@media (scripting: enabled) { .ds.pager > .select { display: flex; } }
@media (scripting: none) { .ds.contextual-menu-trigger.script-only { display: none; } }
```

### Don't

Hide the only way to finish a task under the query
```css
@media (scripting: enabled) {
  .ds.pager > .submit { display: none; }
}
```

---

## CSS anchor positioning for tethered elements

**Identifier:** `cs:css.positioning.anchor`

Prefer CSS anchor positioning (`anchor-name`, `position-anchor`, `anchor()`, and `position-try`) for tethered elements such as popovers, tooltips, and menus. Start from a resilient baseline and layer anchor positioning; JavaScript positioning libraries may be used as fallback when needed. See `cs:ui_blocks.principles.scripting_progressive_enhancement`.

### Do

Start from static positioning and layer anchor positioning.
```css
.tooltip { position: absolute; top: 100%; }
.trigger { anchor-name: --t; }
.tooltip { top: anchor(--t bottom); }
```

### Don't

Default to JavaScript positioning without attempting anchor positioning.
```javascript
window.addEventListener('scroll', () => reposition(tooltip, trigger));
```

---

## Read a guaranteed value bare

**Identifier:** `cs:css.properties.fallbacks`

Read tokens guaranteed by the token layer bare (`var(--color-text)`), without a fallback value. Fallbacks fork the source of truth and hide missing or renamed tokens; bare reads fail visibly. Except: standalone stylesheets loadable outside `@canonical/styles` document their required custom properties in their file header instead of embedding private defaults.

### Do

Read guaranteed tokens bare; document required tokens in standalone headers
```css
@layer ds.reset {
  :where(html) { color: var(--color-text); }
}
```

### Don't

Embed a raw fallback value for a token the composition guarantees
```css
@layer ds.reset {
  /* Bad: hides renamed or unloaded --color-text behind a private copy */
  :where(html) { color: var(--color-text, #111); }
}
```

---

## Design tokens over raw values

**Identifier:** `cs:css.properties.values`

CSS properties must use design tokens for design decisions (see `cs:styling.tokens.creation`) and raw values for properties that are independent from design decisions, or "unthemable.

### Do

Use design tokens for design decisions.
```css
.ds.button {
  /* Design decision uses token */
  background: var(--button-background);
}
```

Use raw values for unthemable properties (independent of design decisions).
```css
.ds.skip-link {
    visibility: hidden;
}
```

### Don't

Use raw values for design decisions.
```css
.ds.button {
  /* Bad: Design decision using raw value */
  background: #0066CC;
}
```

---

## Role-based child class names

**Identifier:** `cs:css.selectors.child_elements`

Child elements within components must use simple, role-based class names (e.g., `.header`, `.content`, `.icon`) scoped by the parent selector, NOT verbose prefixed names that repeat the component name.

### Do

Use simple role-based class names scoped by the parent.
```css
.ds.accordion-item {
  & > .header {
    /* Header styles */
  }

  & > .header > .chevron {
    /* Chevron indicator */
  }

  & > .header > .heading {
    /* Heading text */
  }

  & > .content {
    /* Collapsible content */
  }
}

.ds.breadcrumbs-item {
  & > .link {
    /* Link styles */
  }

  & > .separator {
    /* Separator styles */
  }
}
```

### Don't

Use verbose prefixed class names that repeat the component name.
```css
/* Bad: Redundant component prefix in child class names */
.ds.accordion-item .accordion-item-header {
  /* 'accordion-item-' prefix is redundant */
}

.ds.accordion-item .accordion-item-chevron {
  /* Already scoped by parent, no need to repeat */
}
```

---

## State styling with :has()

**Identifier:** `cs:css.selectors.has`

Use `:has()` to style a component from descendant or sibling state (checked, empty, invalid, open) without JavaScript-managed classes.

### Do

Style a field wrapper from the input's native state with no JavaScript class toggling.
```css
.field:has(input:user-invalid) { --label-color: var(--ds-color-negative); }
.field:has(input:focus) { outline: 2px solid var(--ds-color-focus); }
```

### Don't

Mirror child state onto a parent class with JavaScript when :has() expresses it directly.
```javascript
input.addEventListener('invalid', () => field.classList.add('is-invalid'));
```

---

## The ds selector namespace

**Identifier:** `cs:css.selectors.namespace`

All component selectors must be prefixed with the `.ds` namespace (e.g., `.ds.button`).

### Do

Prefix all component selectors with `.ds`.
```css
/* Component root with namespace */
.ds.button {
  /* Base styles */
}
```

### Don't

Omit the `.ds` namespace from component selectors.
```css
/* Bad: Missing .ds namespace */
.button {
  /* styles */
}
```

---

## Kebab-case class names

**Identifier:** `cs:css.selectors.naming_convention`

Name component root classes `.ds.<kebab-name>` (`UserProfile` → `.ds.user-profile`). Give a parent-owned subcomponent `.ds.<part>` and scope its rules under its parent (`.ds.accordion > .ds.item`) so parts never collide or repeat the parent name. Free-standing or portalled subcomponents use a self-identifying `.ds.<name>` (`.ds.combobox-popover`).

### Do

Use kebab-case `.ds.<name>`, and scope parent-owned subcomponents under their parent with `>`
```css
.ds.user-profile { }
.ds.accordion > .ds.item { }      /* parent-owned subcomponent */
.ds.combobox-popover { }          /* free-standing / portalled subcomponent */
```

### Don't

Use PascalCase, leave a generic part unscoped, or repeat the parent name in the part class
```css
.ds.UserProfile { }               /* Bad: not kebab-case */
.ds.item { }                      /* Bad: generic part collides across parents */
.ds.accordion-item { }            /* Bad: repeats parent when scoped under .ds.accordion > */
```

---

## Reserved class names

**Identifier:** `cs:css.selectors.reserved_names`

Do not reuse the 19 bare class names reserved by the design system for application purposes: `p`, `code`, `light`, `dark`, `grid`, `subgrid`, `ds`, `app`, `site`, `docs`, `comfortable`, `dense`, `surface`, `contrasted`, `modal`, `editorial`, `responsive`, `intrinsic`, and `content-flow`. Never place `ds` on `<html>`; name application classes for your own domain (`cs:css.selectors.semantics`).

### Do

Use reserved names only for their design-system roles and domain names for app elements
```html
<html class="app comfortable light">
  <section class="surface content-flow">
    <div class="report-filters">…</div>
  </section>
</html>
```

### Don't

Repurpose reserved design-system class names for application styling
```html
<!-- Bad: grid, dense, and dark are reserved by the design system -->
<ul class="grid">…</ul>
<table class="dense">…</table>
<button class="dark">…</button>
```

---

## Name classes by purpose, not appearance

**Identifier:** `cs:css.selectors.semantics`

CSS class names must describe the purpose or state of an element, not its appearance.

### Do

Use semantic modifier classes to represent component variations.
```css
/* Semantic modifier for a primary button */
.ds.button.primary {
  --modifier-color: var(--color-primary);
}
```

### Don't

Use non-semantic or presentational class names.
```css
/* Bad: 'big' describes appearance, not purpose */
.ds.button.big {
  padding: 1rem;
}
```

---

## Flat selector specificity

**Identifier:** `cs:css.selectors.specificity`

CSS selectors must follow a strict specificity pattern:
- Component root must use namespace + component name (.ds.button)
- Single modifier class for variants (.ds.button.primary)
- Single attribute for states (.ds.button[disabled])

### Do

Use a single modifier class for component variants.
```css
.ds.button.primary {
  /* Variant: root + modifier (3 classes) */
  background: var(--button-primary-background);
}
```

### Don't

Combine multiple modifiers or mix states with variants.
```css
/* Bad: Mixing variant with state */
.ds.button.primary[disabled].large {
  /* Too specific: root + 2 modifiers + state */
}
```

---

## Activate themes with container classes

**Identifier:** `cs:css.themes.activation`

Theme tokens must be activated through CSS classes on container elements. See `cs:styling.themes.definition` for theme token structure.

### Do

Define semantic tokens within theme classes.
```css
.canonical {
  --spacing-vertical-medium: var(--spacing-unit-2x);
  --color-background: var(--color-neutral-100);
}
```

### Don't

Hardcode theme names in component styles.
```css
/* Bad: Component locked to specific theme */
.ds.button {
  padding: var(--canonical-spacing-vertical-medium);
}
```

---
