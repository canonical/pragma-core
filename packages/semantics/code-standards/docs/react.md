# React Standards

Standards for react development.

## Complete barrel exports

**Identifier:** `cs:react.component.barrel_exports`

The index.ts file must be a complete barrel export for the component folder, re-exporting all public APIs.

### Do

Create an index.ts file that re-exports all public APIs from the component folder.
```typescript
// index.ts
export { default as [MyComponent] } from './[MyComponent].js';
export type * from './types.js';
// If you have multiple components:
export { default as SubComponent } from './SubComponent.js';
```

### Don't

Omit the index.ts file or fail to re-export all public APIs.
```typescript
// Bad: index.ts only exports default, omits types and named exports
export { default } from './[MyComponent].js';
```

Use `export * from './types.js'` as it allows value exports, which is not expected for types files.
```typescript
// Bad: Using export * from './types.js' allows value exports, which is not allowed
export * from './types.js';
```

---

## Class names ordered by specificity

**Identifier:** `cs:react.component.class_name_construction`

Component CSS class names must be constructed following a specific pattern:

1.  Base Class Constant: A `componentCssClassName` constant must be defined at the top of the component file. This constant holds the component's base class name, including the global `ds` scope (e.g., `"ds button"`).
2.  Array Construction: The `className` string must be built from an array of classes.
3.  Class Order: The classes in the array must be ordered from least to most specific to ensure a predictable CSS cascade:
    a. Base Class: The `componentCssClassName` constant.
    b. Modifier Classes: Classes derived from component props (e.g., `emphasis`, `severity`).
    c. Consumer Classes: The `className` prop passed by the consumer.
4.  Filtering and Joining: The array must be processed with `.filter(Boolean).join(" ")` to remove any falsy values (e.g., undefined props, expressions that evaluate to false) and create the final space-delimited string.

### Do

Follow the complete pattern for class name construction.
```tsx
const componentCssClassName = "ds badge";

const Badge = ({
  value,
  className,
  severity,
  ...props
}: BadgeProps): React.ReactElement => {
  return (
    <span
      className={[componentCssClassName, severity, className]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {value}
    </span>
  );
};
```

### Don't

Hardcode the base class name inside the JSX.
```tsx
// Bad: Base class "ds badge" is hardcoded.
<span className={["ds badge", severity, className].filter(Boolean).join(" ")}>
```

Place the consumer `className` prop before other classes.
```tsx
// Bad: Consumer class is first
<span className={[className, componentCssClassName, severity].filter(Boolean).join(" ")}>
```

Use string concatenation or template literals to add class names.
```tsx
// Bad: Harder to read and maintain, vulnerable to inconsistent formatting
<span className={`${componentCssClassName} ${severity} ${className}`}>
```

---

## Unidirectional component dependencies

**Identifier:** `cs:react.component.dependencies`

Place every ontology subcomponent (`ds:Subcomponent`) in `src/lib/subcomponent/<Name>/`, whether or not it belongs to a parent. Keep private implementation helpers inside their parent's `common/` folder. Imports flow downward or sideways—never upward to a parent or into another component's `common/`. Except: a subcomponent that cannot render without its parent's provider may import its parent inside its test file.

### Do

Place ontology subcomponents in `src/lib/subcomponent/` and private helpers in `<Parent>/common/`
```bash
src/lib/
  ├── component/Card/
  │   ├── Card.tsx
  │   └── common/utils/helpers.ts       # private to Card
  └── subcomponent/
      ├── CardHeader/CardHeader.tsx     # parent-owned ontology subcomponent
      └── ComboboxPopover/              # free-standing ontology subcomponent
```

### Don't

Import upward to a parent, or reach into another component's `common/` folder
```typescript
// Bad: subcomponent importing its parent
import Card from "../../component/Card/Card.js";
// Bad: reaching into another component's private common/
import Helper from "../CheckboxField/common/Helper/index.js";
```

---

## File naming by scope

**Identifier:** `cs:react.component.file_naming`

Component folder and file naming is based on scope. Component-specific files (implementation, stories, tests) must be prefixed with the component's name (e.g., `MyComponent.tsx`, `MyComponent.stories.tsx`). Domain-level files that serve the entire folder (e.g., `Context.tsx`, `styles.css`, `types.ts`) should use generic, descriptive names, as the folder already provides the domain context.

### Do

Prefix component-specific files and use generic names for domain-level files.
```
[MyComponent]/
  ├── [MyComponent].tsx           # Component-specific
  ├── [MyComponent].stories.tsx   # Component-specific
  ├── [MyComponent].test.tsx      # Component-specific
  ├── Context.tsx               # Domain-level
  ├── Context.test.tsx          # Domain-level
  ├── types.ts                  # Domain-level
  └── styles.css                # Domain-level
```

### Don't

Add redundant prefixes to domain-level files.
```
[MyComponent]/
  ├── [MyComponent].Context.tsx   # Bad: Redundant prefix
  ├── [MyComponent].types.ts      # Bad: Redundant prefix
  └── [MyComponent].styles.css    # Bad: Redundant prefix
```

---

## Router integration via LinkComponent

**Identifier:** `cs:react.component.link_component`

Components that render multiple navigable items (menus, tabs, breadcrumbs) take a single `LinkComponent` prop (`ComponentType<LinkComponentProps> | "a"`, defaulting to `"a"`); single-element wrappers use polymorphic `as`. Render unlinked or disabled items as `<span>` and mark active items with `aria-current`. Except: a `role="menu"` `<a href>` intercepts unmodified primary clicks with `onSelect` (`preventDefault()`); an unreachable icon link renders `<button aria-disabled="true">`.

### Do

Render navigable items through the shared `LinkComponent` prop and non-navigable items as `<span>`
```tsx
const Item = ({ url, label, active, disabled, LinkComponent = "a" }: ItemProps) => {
  const current = active ? "page" : undefined;
  return url && !disabled
    ? <LinkComponent href={url} aria-current={current}>{label}</LinkComponent>
    : <span aria-current={current}>{label}</span>;
};
```

### Don't

Use polymorphic `as` on a multi-item component, copy a bespoke link interface, or render a link without a destination
```tsx
// Bad: `as` on a multi-item component, and rendering a link with no href
interface TabsProps { as?: ElementType; items: { href?: string }[]; }
const Item = ({ href, active, as: As = "a" }: ItemProps) => (
  <As href={href} aria-selected={active}>{label}</As>
);
```

---

## PascalCase component names

**Identifier:** `cs:react.component.naming`

Components must use PascalCase naming and be descriptive of their purpose.

### Do

Use PascalCase and descriptive names for components:
UserProfile
NavigationBar
SearchResultList

### Don't

Use non-PascalCase or unclear names:
userProfile
navigation_bar
searchresultlist

---

## Documented and spreadable props

**Identifier:** `cs:react.component.props`

Component props must:
- Be documented with TSDoc comments
- Be destructured when used in markup
- Be spread to the root element when unused
- Follow type-specific patterns based on what the component renders

### Do

Document props with TSDoc comments and use proper destructuring and spreading.
```typescript
interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** The button's text content */
  label: string;
  /** Optional icon to display before the label */
  icon?: React.ReactNode;
  /** Visual emphasis of the button */
  emphasis?: ModifierFamily<"emphasis">;
}

const Button = ({
  label,
  icon,
  emphasis,
  className,
  ...props  // Spread unused HTML button props
}: ButtonProps) => (
  <button
    className={[componentCssClassName, emphasis, className].filter(Boolean).join(" ")}
    {...props}
  >
    {icon}
    <span>{label}</span>
  </button>
);
```

### Don't

Mix explicit and spread props or destructure props unnecessarily.
```typescript
// Bad: Mixing explicit props with spread
const Button = (props: ButtonProps) => (
  <button
    className={props.className}
    onClick={props.onClick}  // Should be in ...props
    {...props}              // Now duplicates onClick
  >
    {props.label}
  </button>
);

// Bad: Unnecessarily destructuring HTML props
const Button = ({
  label,
  className,
  onClick,     // Should be in ...props
  onFocus,     // Should be in ...props
  disabled,    // Should be in ...props
  ...props
}: ButtonProps) => (
  <button
    className={className}
    onClick={onClick}     // Explicit when it could be spread
    onFocus={onFocus}    // Explicit when it could be spread
    disabled={disabled}  // Explicit when it could be spread
    {...props}
  >
    {label}
  </button>
);
```

---

## Extend native HTML element props

**Identifier:** `cs:react.component.props.html_rendering`

A component's props type must extend the native props of the element it renders as its root: a design-system-owned `OwnProps` intersected with that tag's `ComponentProps`, with the design-system keys omitted from the native half.

### Do

Intersect the design-system props with the root tag's native props, omitting the DS-owned keys.
```typescript
import type { ComponentProps } from "react";

type OwnProps = {
  /** Visual prominence of the button. */
  importance?: "primary" | "secondary";
};

// Change "button" to whatever element the component actually renders as its root.
export type ButtonProps = OwnProps & Omit<ComponentProps<"button">, keyof OwnProps>;
```

Destructure every DS-owned prop out, spread the rest onto the root, and set DS-controlled attributes after the spread so they win.
```tsx
const Button = ({ importance, className, ...rest }: ButtonProps) => (
  // type is set before the spread, so a caller can still override it;
  // className is merged rather than replaced.
  <button type="button" {...rest} className={["ds", importance, className].filter(Boolean).join(" ")} />
);
```

State any further exclusion the component deliberately controls, and say why.
```typescript
// The design system owns href and tabIndex on this component, so they are
// excluded from the native half rather than left for a caller to set.
export type SkipLinkProps = OwnProps &
  Omit<ComponentProps<"a">, keyof OwnProps | "href" | "tabIndex">;
```

A component with no single native root is exempt — and says so in the file, so a later reader knows it was decided rather than missed. Check first: a component that renders a wrapper element has a root, however composite it looks.
```typescript
/**
 * Internal renderer props — exempt from the native-prop extension convention.
 * This is not a public component and has no single native root the consumer
 * styles: it receives a ready-made ARIA/roving prop bag from the menu hook and
 * spreads that onto its element instead of extending a tag's native props.
 */
export interface ItemProps {
  item: _Item<MenuItem>;
  itemProps: Record<string, unknown>;
}
```

### Don't

Use `interface … extends` for the native half. It does not distribute over unions, so a component with two root forms silently loses its discriminant.
```typescript
// Bad: an interface cannot express the union case, and extending one
// alongside union members can collapse the props to `any`.
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  importance?: "primary" | "secondary";
}
```

Reach for the per-element `XxxHTMLAttributes<T>` interfaces. They are easy to mis-instantiate against an element the component does not render.
```typescript
// Bad: says HTMLDivElement while the component renders a <section>.
// ComponentProps<"section"> cannot be wrong in that way.
export interface SectionProps extends React.HTMLAttributes<HTMLDivElement> {
  spacing?: "tight" | "loose";
}
```

Re-declare attributes the native props already carry — they drift from the DOM and hide which props the design system actually owns.
```typescript
// Bad: every one of these already exists on ComponentProps<"button">.
export interface ButtonProps {
  importance?: "primary" | "secondary";
  id?: string;
  className?: string;
  disabled?: boolean;
  onClick?: () => void;
}
```

Use `ComponentPropsWithoutRef` on React 19, where `ref` is an ordinary prop and belongs in the surface.
```typescript
// Bad on React 19: drops ref from the public props for no reason.
export type ButtonProps = OwnProps &
  Omit<ComponentPropsWithoutRef<"button">, keyof OwnProps>;
```

Give the design-system half the public name and invent a suffixed one for the finished type. A `Type` suffix carries no information — the position already says it is a type — and it appears when the good name is taken, which is the collision to fix rather than work around.
```typescript
// Bad: a consumer importing ChipProps reasonably expects the props of <Chip>,
// and receives the design-system fields with none of the native ones. The name
// that reads correctly is the one that is wrong.
export interface ChipProps { criticality?: Criticality }
export type ChipPropsType = InteractiveChipProps | StaticChipProps;

// Good: the finished type takes the name, the design-system half is private.
type OwnProps = { criticality?: Criticality };
export type ChipProps = InteractiveChipProps | StaticChipProps;
```

---

## Namespaced props for inner components

**Identifier:** `cs:react.component.props.wrapper`

Wrapper components must use namespaced props for inner components and accept unscoped props for the wrapper element.

### Do

Use namespaced props for inner components and unscoped props for the wrapper element.
```tsx
interface ThumbnailSectionProps extends SectionProps {
  /** Props for the thumbnail image */
  imageProps: Omit<React.ImgHTMLAttributes<HTMLImageElement>, "alt"> & {
    alt: string;
  };
}

const ThumbnailSection = ({
  imageProps,
  className,
  ...props
}: ThumbnailSectionProps) => (
  <Section className={[componentCssClassName, className].filter(Boolean).join(" ")} {...props}>
    <img {...imageProps} />
  </Section>
);
```

### Don't

Mix prop scopes between wrapper and inner components.
```tsx
interface ThumbnailSectionProps {
  src: string;      // Bad: Unscoped image props
  alt: string;      // Bad: Unscoped image props
  width: number;    // Bad: Ambiguous - for image or section?
}

const ThumbnailSection = ({ src, alt, width, ...props }: ThumbnailSectionProps) => (
  <Section {...props}>
    <img src={src} alt={alt} width={width} />
  </Section>
);
```

---

## Context provider file structure

**Identifier:** `cs:react.component.structure.context`

Use `Provider.tsx` as a context provider's main component file beside `Context.tsx`, `types.ts`, and `hooks/useProviderState.ts` (with `UseProviderStateProps` and `UseProviderStateResult` in `hooks/types.ts`). Re-export `Provider` as the folder's named component in `index.ts`. The context value returned by `useProviderState` may carry imperative handles (such as an announcer) alongside state and setters.

### Do

Separate context, provider, and state hook into their dedicated files
```
[MyComponent]/
├── Context.tsx               # createContext<ContextOptions | undefined>(undefined)
├── Provider.tsx              # calls useProviderState(), wraps children in Context.Provider
├── index.ts                  # export { default as [MyComponent] } from "./Provider.js"
├── types.ts                  # ProviderProps, ContextOptions (state, setters, optional handles)
└── hooks/
    ├── index.ts
    ├── types.ts              # UseProviderStateProps (tuple, no children), UseProviderStateResult
    └── useProviderState.ts   # owns provider state and returns ContextOptions
```

### Don't

Duplicate `[MyComponent].tsx` beside `Provider.tsx`, nest in `context/`, or inline state inside `Provider.tsx`
```tsx
// Bad: state logic mixed directly into Provider.tsx
export const Provider = ({ children }: ProviderProps) => {
  const [state, setState] = useState(false);
  return <Context.Provider value={{ state, setState }}>{children}</Context.Provider>;
};
```

---

## One folder per component

**Identifier:** `cs:react.component.structure.folder`

Each component must reside in its own folder, which contains all related files: component implementation, tests, type definitions, and optionally stories and styles. Some components may be styleless or may not have stories; in these cases, styles.css and [MyComponent].stories.tsx are optional. Context providers follow a different structure (see cs:react.component.structure.context).

### Do

Place all component-related files within a single folder named after the component.
```bash
[MyComponent]/
  ├── [MyComponent].tsx
  ├── [MyComponent].stories.tsx
  ├── [MyComponent].test.tsx
  ├── index.ts
  ├── styles.css
  └── types.ts
```

### Don't

Scatter component files across different parts of the application.
```bash
# Bad: Files are not co-located
components/
  ├── [MyComponent].tsx
stories/
  └── [MyComponent].stories.tsx
styles/
  └── [MyComponent].css
```

---

## Public and private subcomponent exports

**Identifier:** `cs:react.component.subcomponent_export_api`

Attach tight, single-parent anatomical subcomponents to their parent with `Object.assign` (`Card.Header`, one level deep) so JSDoc survives TypeScript compilation. Export free-standing, shared, or heavy optional subcomponents by name from the package root (`ComboboxPopover`, `DataViewsQueryBar`) for tree-shaking. Keep data-rendered helpers private.

### Do

Attach tight anatomical parts via `Object.assign`; export independent or optional subcomponents by name
```tsx
// Tight anatomical compound (attached via Object.assign, one level deep)
const Card = Object.assign(CardBase, { Header: CardHeader, Content: CardContent });

// Free-standing or heavy optional subcomponent (named root export for tree-shaking)
export { Card, ComboboxPopover, DataViews, DataViewsQueryBar } from "./lib/index.js";
```

### Don't

Export private data-rendered helpers, nest dot notation two levels deep, or mutate properties directly
```tsx
// Bad: direct mutation strips JSDoc in TypeScript 7, and two-level nesting
Card.Header = CardHeader;
<Card><Card.Header><Card.Header.Title /></Card.Header></Card>

// Bad: exporting a private helper rendered from props/data
export { SideNavigation, SideNavigationItem } from "./lib/index.js";
```

---

## Component TSDoc from the ontology

**Identifier:** `cs:react.component.tsdoc`

Copy the ontology block's `ds:summary` verbatim into the component's TSDoc, include `@implements <uri>`, and omit `@example` blocks (stories serve as examples). You may add one short paragraph after `ds:summary` describing framework-specific behaviour shipped beyond the abstract block.

### Do

Copy `ds:summary` verbatim, optionally add one implementation paragraph, and include `@implements`
```typescript
/**
 * A tooltip displays a brief, non-interactive label when a user hovers or
 * focuses its trigger.
 *
 * This React implementation also exports `withTooltip` for wrapping existing
 * triggers and supports controlled `open` state.
 *
 * `import { Tooltip } from "@canonical/react-ds-global";`
 *
 * @implements ds:global.component.tooltip
 */
```

### Don't

Paraphrase the ontology summary, add `@example` blocks, or omit `@implements`
```typescript
// Bad: custom paraphrase, @example block, and missing @implements
/**
 * Tooltip component for hover hints.
 * @example <Tooltip text="Hint"><button>Info</button></Tooltip>
 */
```

---

## Import statement in TSDoc

**Identifier:** `cs:react.component.tsdoc.import`

Include the consumer's import statement in backticks on its own TSDoc line before `@implements`: name the exported symbol (`import { ComboboxPopover }`), or the parent for a dot-attached part (`import { Card }` for `Card.Header`). Except: private subcomponents have none. Provisional: temporary until the design system docsite generates import snippets directly.

### Do

Show the consumer's import on its own line before `@implements`
```typescript
/**
 * The header of a card, holding its title and actions.
 *
 * `import { Card } from "@canonical/react-ds-global";`
 *
 * @implements ds:global.subcomponent.card-header
 */
```

### Don't

Name a local unexported alias, or add an import line to a private helper
```typescript
// Bad: the package exports FieldError as Error
/** `import { FieldError } from "@canonical/react-ds-global-form";` */

// Bad: Item is a private helper of SideNavigation
/** `import { SideNavigation } from "@canonical/react-ds-global";` */
```

---

## Single-concern custom hooks

**Identifier:** `cs:react.hooks.custom`

A hook takes its required inputs positionally and its optional ones — any that may be omitted or has a default — in one trailing `options` object. `[HookName]Props` is the tuple of its arguments, in `hooks/types.ts`.

### Do

Pass required inputs by position and optional ones in `options`
```typescript
// hooks/types.ts
export type UseDataViewsValueProps<T, S> = [
  channel: Channel<T>,
  options?: { select?: (value: T) => S; isEqual?: (a: S, b: S) => boolean },
];

useDataViewsValue(channel, { select, isEqual });
useDataViewsFilter(collection, field, { operator });
useLocalized(messages);
```

### Don't

Put a required input in an object, or an optional one by position
```typescript
// Bad: channel is required
useDataViewsValue({ channel, select });

// Bad: disabled is optional
useQueryChip(children, disabled);
```

---

## Descriptive use-prefixed hook names

**Identifier:** `cs:react.hooks.naming`

The hook name must start with 'use' and clearly describe its purpose.

### Do

Name custom hooks so the hook name starts with 'use' and is descriptive
```typescript
useWindowSize()
useAuthentication()
useFormValidation()
```

### Don't

Name hooks without the 'use' prefix at the start of the hook name
```typescript
windowSize()
getAuth()
formValidation()
```

---
