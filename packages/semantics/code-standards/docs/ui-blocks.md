# UI Blocks Standards

Standards for ui-blocks development.

## Native form validation

**Identifier:** `cs:ui_blocks.forms.native_validation`

Express form constraints with native HTML attributes (e.g., `required`, `type=email`, `pattern`, `min`, `max`, `minlength`, etc.) and style state with `:user-valid` and `:user-invalid`. Treat native validation as the baseline; advanced JavaScript validation may be layered on top, not used as a replacement.

### Do

Declare constraints natively and style after interaction.
```html
<label for="email">Email</label>
<input id="email" name="email" type="email" required />
<style>
  input:user-invalid { border-color: var(--ds-color-negative); }
</style>
```

### Don't

Disable native validation by default and rebuild it in JavaScript.
```html
<form novalidate>
  <input name="email" /><!-- all checks deferred to a script -->
</form>
```

---

## Native lazy media loading

**Identifier:** `cs:ui_blocks.media.lazy_loading`

Use native lazy-loading (`loading=lazy`, `decoding=async`) and responsive sources (`srcset`, `sizes`) instead of JavaScript lazy-loader patterns.

### Do

Defer offscreen images natively while keeping a real, responsive source.
```html
<img src="card-800.jpg" srcset="card-400.jpg 400w, card-800.jpg 800w"
     sizes="(max-width: 600px) 400px, 800px"
     width="800" height="450" loading="lazy" decoding="async" alt="Product overview" />
```

### Don't

Defer real media sources to JavaScript with placeholder-src lazy-loader patterns.
```html
<img src="blank.gif" data-src="card-800.jpg" class="lazy" alt="Product overview" />
```

---

## Progressive enhancement baseline

**Identifier:** `cs:ui_blocks.principles.scripting_progressive_enhancement`

Build every UI block in layers: semantic HTML first, CSS for presentation and declarative interactivity second, and client-side JavaScript as an optional final layer. The primary task must still work when JavaScript does not load or is disabled.

### Do

Render the core task in HTML that works on its own; a real link navigates and a real form submits to a server endpoint.
```html
<form action="/search" method="get">
  <label for="q">Search</label>
  <input id="q" name="q" type="search" required />
  <button type="submit">Search</button>
</form>
```

### Don't

Gate the core task behind JavaScript so it is unreachable until, and unless, a script runs.
```html
<div class="button" onclick="doSearch()">Search</div>
```

---

## Inline style values from data

**Identifier:** `cs:ui_blocks.security.inline_style_values`

A value from outside the component reaches an inline style only through a guard that maps it to a fixed set. A typed style key does not check the value. Prefer a data attribute or a modifier class.

### Do

Check the value against a fixed set, and carry it as an attribute the stylesheet reads.
```tsx
const ALIGNMENTS = ["left", "center", "right"] as const;
type Alignment = (typeof ALIGNMENTS)[number];

const isAlignment = (value: unknown): value is Alignment =>
  ALIGNMENTS.includes(value as Alignment);

const Cell = ({ align, children }: CellProps) => (
  <td data-align={isAlignment(align) ? align : undefined}>{children}</td>
);
```

### Don't

Pass an unchecked value to a style, even under a typed key: the server writes it as it is.
```tsx
// align = "left;background:url(https://evil.example/x)" renders as
// <td style="text-align:left;background:url(https://evil.example/x)">
const Cell = ({ align, children }: CellProps) => (
  <td style={{ textAlign: align }}>{children}</td>
);
```

---

# No-JavaScript

> **Scope:** These standards apply where requirements include operation before or without client-side JavaScript. They do not apply to flows explicitly dependent on a client-side application runtime. Use declarative platform features only when they meet the product's browser-support requirements, or provide an appropriate fallback.

## Honor ARIA behavior contracts

**Identifier:** `cs:ui_blocks.nojs.aria_contracts`

Do not server-render ARIA roles, states, or properties that advertise interactive behavior unless that behavior is available at first paint. If behavior depends on scripting, gate ARIA contracts until hydration confirms scripting is active. Use native semantics as the baseline.

### Do

Render a semantic baseline first; apply ARIA contracts only after hydration and behavior wiring are active.
```html
<nav><a href="#overview">Overview</a> <a href="#specs">Specs</a></nav>
<section id="overview"><h2>Overview</h2>...</section>
<section id="specs"><h2>Specs</h2>...</section>

<script type="module">
    const tabs = document.querySelector('nav');
    if (tabs) {
        // After hydration and keyboard behavior setup, apply ARIA tab roles/states.
    }
</script>
```

### Don't

Server-render ARIA semantics before hydration when scripts may fail or be unavailable.
```html
<div role="tablist">
  <button role="tab" aria-selected="true" aria-controls="overview">Overview</button>
  <button role="tab" aria-selected="false" aria-controls="specs">Specs</button>
</div>
```

---

## Modal dialogs with the dialog element

**Identifier:** `cs:ui_blocks.nojs.dialog`

Use native `<dialog>` for modal dialogs and control it declaratively with invoker commands (`show-modal` and `close`). See cs:ui_blocks.nojs.invoker_commands.

### Do

Open and close a modal declaratively with invoker commands.
```html
<button commandfor="confirm" command="show-modal">Delete</button>
<dialog id="confirm" aria-labelledby="confirm-title">
  <h2 id="confirm-title">Delete item?</h2>
  <button commandfor="confirm" command="close">Cancel</button>
</dialog>
```

### Don't

Fake a modal with a positioned div, which lacks focus trapping and background inertness.
```html
<div class="overlay"><div class="modal" role="dialog">...</div></div>
```

---

## Disclosure and accordion with details/summary

**Identifier:** `cs:ui_blocks.nojs.disclosure`

Use native `<details>` and `<summary>` for disclosure. Use a shared `name` attribute to create a single-open accordion without JavaScript. Do not add `role` or `aria-expanded`; the element manages semantics and state.

### Do

Build a single-open accordion by giving each `<details>` the same `name`.
```html
<details name="faq">
  <summary>How do I reset my password?</summary>
  <p>Use the reset link on the sign-in page.</p>
</details>
<details name="faq">
  <summary>How do I contact support?</summary>
  <p>Email support@example.com.</p>
</details>
```

### Don't

Re-implement disclosure with a generic element and JavaScript, losing built-in focus, keyboard, and state semantics.
```html
<div class="summary" onclick="toggle(this)">How do I reset my password?</div>
<div class="panel" hidden>Use the reset link on the sign-in page.</div>
```

---

## Declarative button behavior with invoker commands

**Identifier:** `cs:ui_blocks.nojs.invoker_commands`

Wire buttons to interactive elements declaratively with the Invoker Commands API (`command` and `commandfor`) instead of attaching click listeners when possible. Prefer built-in commands (`toggle-popover`, `show-modal`, `close`, `request-close`) over custom commands that require JavaScript. See cs:ui_blocks.nojs.popover. See cs:ui_blocks.nojs.dialog.

### Do

Use a built-in command to toggle a popover with no event listener.
```html
<button commandfor="tips" command="toggle-popover">Tips</button>
<div id="tips" popover>Keyboard shortcuts: ...</div>
```

### Don't

Reach for a click listener for an action the platform already provides declaratively.
```javascript
document.querySelector('#btn').addEventListener('click', () => tips.togglePopover());
```

---

## Non-modal overlays with the Popover API

**Identifier:** `cs:ui_blocks.nojs.popover`

Use the declarative Popover API (`popover` with `popovertarget`) for non-modal overlays such as menus, tooltips, and toasts. Use a real `<button>` as the trigger.

### Do

Toggle a non-modal menu declaratively with popovertarget.
```html
<button popovertarget="menu">Actions</button>
<div id="menu" popover>
  <button>Rename</button>
  <button>Delete</button>
</div>
```

### Don't

Hand-roll an overlay with manual outside-click and Escape handling that only works once JavaScript runs.
```html
<button onclick="openMenu()">Actions</button>
<div class="menu" style="display:none" id="menu"><!-- bespoke dismiss logic --></div>
```

---

## Form-state toggles, not checkbox hacks

**Identifier:** `cs:ui_blocks.nojs.toggles`

Use `:checked` styling for real form state only (checkboxes and radios that submit values). Do not repurpose hidden checkboxes to power menus, dialogs, or disclosure; use `<details>`, `popover`, or `<dialog>` instead. See cs:ui_blocks.nojs.disclosure. See cs:ui_blocks.nojs.popover. See cs:ui_blocks.nojs.dialog.

### Do

Use a real checkbox for a real on/off setting that submits with the form.
```html
<label><input type="checkbox" name="notifications" /> Email notifications</label>
```

### Don't

Drive a navigation menu with a hidden checkbox, exposing checkbox semantics for a button-like control.
```html
<input type="checkbox" id="nav-toggle" hidden>
<label for="nav-toggle">Menu</label>
<nav class="drawer"><!-- shown via #nav-toggle:checked ~ .drawer --></nav>
```

---
