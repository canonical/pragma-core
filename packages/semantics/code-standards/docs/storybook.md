# Storybook Standards

Standards for storybook development.

## Iframe docs previews for container-escaping elements

**Identifier:** `cs:storybook.docs.iframe_overlay`

Stories that render container-escaping elements — top-layer dialogs and popovers, `position: fixed` elements or portalled content — must set `parameters.docs.story.inline` to `false` with an explicit `iframeHeight`, so the docs preview renders in its own iframe.

### Do

Render container-escaping stories as iframed previews.
```typescript
const meta = {
  title: "patterns/Modal",
  component: Modal,
  parameters: {
    docs: {
      story: {
        inline: false,
        iframeHeight: "480px",
      },
    },
  },
} satisfies Meta<typeof Modal>;
```

### Don't

Render container-escaping stories inline.
```typescript
const meta = {
  title: "patterns/Modal",
  component: Modal,
  // Bad: the modal escapes into the docs page's top layer
  parameters: {
    docs: {
      story: {
        inline: true,
      },
    },
  },
} satisfies Meta<typeof Modal>;
```

---

## Documentation from TSDoc

**Identifier:** `cs:storybook.documentation.source`

Component documentation must primarily come from TSDoc comments on the component signature and props. Storybook docs overrides should only be used when the documentation needs to differ between code and Storybook contexts.

### Do

Use TSDoc comments for primary documentation.
```typescript
// ContextualMenu/types.ts
export interface ContextualMenuProps extends HTMLAttributes<HTMLDivElement> {
  /** The element that triggers the contextual menu */
  children: ReactElement;
  /** The items to display in the contextual menu */
  items: MenuItem[];
}

// ContextualMenu/ContextualMenu.tsx
/**
 * A wrapper component that adds a contextual menu to its children.
 * The menu appears when the children are clicked or activated via keyboard.
 */
const ContextualMenu = ({
  children,
  items,
}: ContextualMenuProps): ReactElement => {
  // ...
};
```

### Don't

Add documentation in Storybook parameters when TSDoc is sufficient.
```typescript
export const Default: Story = {
  parameters: {
    docs: {
      description: {
        component: "A wrapper component that adds a contextual menu to its children" // Covered in TSDoc
      }
    }
  }
};
```

---

## Shared decorators for context

**Identifier:** `cs:storybook.story.decorator`

Decorators must be used to wrap stories in common context providers or layout elements. Decorators should generally be defined in `storybook/decorators.tsx` and be imported as `decorators` in the storybook file. Decorators may be defined inline in story files in limited circumstances when it would be difficult to globally define a semantic decorator (e.g., a decorator that provides mock data specific to that component).

### Do

Use decorators for static context or layout wrapping.
```typescript
// storybook/decorators.tsx

export const theme = (Story: StoryFn<typeof Component>) => (
  <ThemeProvider theme="dark">
    <Story />
  </ThemeProvider>
);

export const config = (Story: StoryFn<typeof Component>) => (
  <ConfigProvider locale="en">
    <Story />
  </ConfigProvider>
);

// src/ui/<ComponentName>/<ComponentName>.stories.tsx

import * as decorators from "storybook/decorators.js";
export const WithTheme: Story = {
  decorators: [decorators.theme],
  args: {
    variant: "primary"
  }
};

// Component-level decorator in meta, applies to all stories in this file.
const meta = {
  decorators: [decorators.config],
} satisfies Meta<typeof Component>;

export default meta;
```

### Don't

Use function-based stories for static wrapping that could be done with decorators.
```typescript
// Bad: Using function-based story for static wrapping
export const WithTheme = (args: ComponentProps) => (
  <ThemeProvider theme="dark">
    <Component {...args} />
  </ThemeProvider>
);
```

---

## Document usage, not implementation

**Identifier:** `cs:storybook.story.documentation`

Story documentation must focus on usage patterns and variations, not implementation details. Each story should demonstrate a specific use case or variation.

### Do

Document usage patterns and variations.
```typescript
export const WithCustomTrigger: Story = {
  args: {
    trigger: <button>Custom Trigger</button>
  },
  parameters: {
    docs: {
      description: {
        story: "The component accepts a custom trigger element to replace the default button."
      }
    }
  }
};
```

### Don't

Document implementation details or internal behavior.
```typescript
export const Default: Story = {
  parameters: {
    docs: {
      description: {
        story: "Uses React.createPortal internally to render the popup" // Bad: Implementation detail
      }
    }
  }
};
```

---

## Ontology tier folders and titles

**Identifier:** `cs:storybook.story.folders`

Organize stories and blocks by ontology tier under `src/lib/` (`component/`, `subcomponent/`, `pattern/`, `group/`), and mirror that tier in `title`. Keep unfinished components in their target tier and mark stability with `@experimental` and Storybook `tags: ["experimental"]` instead of isolating them in `_work_in_progress/`. Except: non-tier machinery (`hooks/`, `virtualization/`) sits beside `common/` and `utils/`; recipes sit beside their component and title under it.

### Do

Folder and title by tier, mark unfinished blocks with `tags`, and nest recipes under their component.
```typescript
// src/lib/component/ColorPicker/ColorPicker.stories.tsx (WIP in its target tier)
const meta = {
  title: "components/ColorPicker",
  tags: ["experimental"],
} satisfies Meta<typeof Component>;

// src/lib/component/DataTable/DataTable.recipes.stories.tsx
const meta = { title: "components/DataTable/Recipes" } satisfies Meta<typeof Component>;
```

### Don't

Use a maturity folder as the top title segment, or create a top-level `Recipes/` group.
```typescript
const meta = { title: "_work_in_progress/ColorPicker" } satisfies Meta<typeof Component>;
const meta = { title: "Recipes/DataTable" } satisfies Meta<typeof Component>;
```

---

## Choosing a story format

**Identifier:** `cs:storybook.story.format`

Write stories as CSF3 objects (`StoryObj`) driven by `args` rather than bare function stories. Add a `render` function when a story needs local state or custom children, or set `render` once on `meta` to share a wrapper across stories. Except: Svelte stories use Svelte CSF.

### Do

Hold state in a CSF3 `render` function.
```typescript
export const Controlled: Story = {
  args: { label: "Filters" },
  render: function RenderControlled(args) {
    const [open, setOpen] = useState(false);
    return <Component {...args} open={open} onOpenChange={setOpen} />;
  },
};
```

### Don't

Hold state in a bare function story.
```typescript
export const Controlled = (args: ComponentProps) => {
  const [open, setOpen] = useState(false);
  return <Component {...args} open={open} onOpenChange={setOpen} />;
};
```

---

## Generic component import alias

**Identifier:** `cs:storybook.story.import`

Stories must import their component as 'Component' to maintain a consistent, generic reference that is decoupled from the specific component name.

### Do

Import the component generically as 'Component'.
```typescript
import Component from "./SkipLink.js";

const meta = {
  title: "SkipLink",
  component: Component,
} satisfies Meta<typeof Component>;

export const Default: Story = {
  args: {
    children: "Skip to main content"
  }
};
```

### Don't

Import the component using its specific name.
```typescript
import SkipLink from "./SkipLink.js";

const meta = {
  title: "SkipLink",
  component: SkipLink,  // Bad: Using specific component name
} satisfies Meta<typeof SkipLink>;
```

---

## Story naming conventions

**Identifier:** `cs:storybook.story.naming`

Story names must be descriptive and follow a consistent pattern. Use PascalCase for story exports and natural language for story titles.

### Do

Use clear, descriptive names that indicate the variation.
```typescript
export const WithCustomStyles: Story = {
  args: {
    className: "custom",
    children: "Styled Content"
  },
  parameters: {
    docs: {
      description: {
        story: "Demonstrates custom styling options"
      }
    }
  }
};
```

### Don't

Use technical or implementation-focused names.
```typescript
export const TestCase1: Story = {  // Bad: Non-descriptive name
  args: {
    _testFlag: true,  // Bad: Implementation detail
    children: "Content"
  }
};
```

---

## Group stories by feature

**Identifier:** `cs:storybook.story.organization`

Stories must be organized into logical groups that demonstrate related features and variations. Each story should focus on a specific use case or feature, with clear naming that indicates what aspect of the component it demonstrates.

### Do

Group related features with clear, descriptive names.
```typescript
// Basic usage
export const Default: Story = {
  args: {
    mainId: "main",
    children: "Skip to main content"
  }
};

// Custom element targeting
export const CustomMainElement: Story = {
  args: {
    mainId: "my-main-element",
    children: "Skip to main content"
  }
};

// Content customization
export const CustomText: Story = {
  args: {
    mainId: "main",
    children: "Jump to content"
  }
};
```

### Don't

Use unclear names or mix unrelated features in a single story.
```typescript
// Bad: Unclear what this story demonstrates
export const Variant1: Story = {
  args: {
    mainId: "custom",
    children: "Skip",
    className: "special",
    onClick: () => {},
    style: { color: "red" }
  }
};
```

---

## Nest subcomponents under their parent

**Identifier:** `cs:storybook.story.subcomponent_nesting`

Title a parent-owned or dot-attached subcomponent under its parent in the Storybook sidebar (`components/<Parent>/<Part>` or `patterns/<Parent>/<Part>`), even when its source lives in `src/lib/subcomponent/`. Title free-standing or shared subcomponents under `subcomponents/<Name>`.

### Do

Nest parent-owned subcomponents under their parent; place free-standing ones under `subcomponents/`.
```typescript
// src/lib/subcomponent/AccordionItem/AccordionItem.stories.tsx (parent-owned)
const meta = { title: "components/Accordion/Item" } satisfies Meta<typeof Component>;

// src/lib/subcomponent/ComboboxPopover/ComboboxPopover.stories.tsx (free-standing)
const meta = { title: "subcomponents/ComboboxPopover" } satisfies Meta<typeof Component>;
```

### Don't

List a parent-owned subcomponent at the top level of `subcomponents/` under its bare part name.
```typescript
// Bad: Accordion.Item belongs under components/Accordion/Item
const meta = { title: "subcomponents/Item" } satisfies Meta<typeof Component>;
```

---

## Behavior testing with play functions

**Identifier:** `cs:storybook.story.testing`

Stories that test component behavior must use the `play` function to simulate user interactions and verify expected outcomes.

### Do

Use play functions to test interactive behavior.
```typescript
export const InteractionTest: Story = {
  args: {
    children: "Click Me",
    onClick: () => {}
  },
  play: async ({ canvasElement, args }) => {
    const button = canvasElement.querySelector("button");
    await userEvent.click(button);
    await expect(args.onClick).toHaveBeenCalled();
  }
};
```

### Don't

Test implementation details or internal state.
```typescript
export const InternalTest: Story = {
  play: async ({ component }) => {
    // Bad: Testing internal implementation
    expect(component._internalState).toBe(true);
  }
};
```

---

## Hide test-only stories

**Identifier:** `cs:storybook.story.visibility`

Stories that exist solely for testing or visual coverage but don't represent valid usage patterns must be hidden from documentation and the sidebar using tags.

### Do

Hide test-only stories that don't represent valid usage.
```typescript
export const FocusedState: Story = {
  args: {
    isOpen: true,
    children: "Test Content"
  },
  tags: ["!dev", "!autodocs"],
  play: async ({ canvasElement }) => {
    const element = canvasElement.querySelector(".component");
    element.focus();
  }
};
```

### Don't

Show implementation details or test states in documentation.
```typescript
export const InternalTestState: Story = {
  args: {
    _internalProp: true,  // Bad: Exposing internal state
    children: "Test"
  },
  parameters: {
    docs: {
      description: { story: "Tests internal state" }  // Bad: Implementation detail
    }
  }
};
```

---
