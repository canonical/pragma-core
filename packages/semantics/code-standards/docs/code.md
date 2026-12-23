# Code Standards

Standards for code development.

## Mark experimental APIs

**Identifier:** `cs:code.api.stability`

Experimental APIs must be marked with the @experimental JSDoc tag in type definition files. The tag must include a description of what is experimental.

### Do

Mark an experimental interface with a clear @experimental JSDoc tag and description.
```typescript
/**
 * Configuration for the data processing pipeline.
 * @experimental The streaming API is experimental and may change
 * in future releases. Currently, it only supports JSON data.
 */
interface PipelineConfig {
  // ...
}
```

Add an @experimental tag to a specific property with context about its experimental status.
```typescript
interface PipelineConfig {
  /**
   * @experimental The custom transformers API is in beta, and the interface
   * may change to support stronger type validation.
   */
  transformers?: DataTransformer[];
}
```

Describe the experimental status and any future plans for the API.
```typescript
interface CacheConfig {
  /**
   * @experimental The distributed cache API is experimental and will be
   * replaced with a new consensus-based implementation in v2.1.
   */
  distributed?: boolean;
}
```

### Don't

Use the @experimental tag without an explanation.
```typescript
interface ProcessorConfig {
  /** @experimental */ // Bad: No context provided.
  streaming?: boolean;
}
```

Use the @experimental tag without describing what is experimental.
```typescript
/**
 * @experimental // Bad: No description of what is experimental.
 */
interface QueueConfig {
  processor: (item: any) => Promise<void>;
}
```

---

## Safe array access with .at()

**Identifier:** `cs:code.array.safe_access`

Use `.at(i)` instead of `arr[i]` so TypeScript surfaces `undefined` for out-of-bounds indices. Except: performance-critical loops over numeric typed arrays (e.g. `Float64Array`) may use `a[i] as number` when the loop bounds `i` to `a.length`.

### Do

Use `.at()` for index-based array access
```typescript
const first = items.at(0);
const last = items.at(-1);
```

### Don't

Read an array element by brackets
```typescript
const first = items[0];
```

---

## Assert invariants at runtime

**Identifier:** `cs:code.assertion.non_null`

Check non-null assumptions at runtime instead of using `!` or `as T` to strip `null`/`undefined`, which hides bugs at runtime. Except: an inline `!` or `as T` already guarded on the same line, or `a[i] as number` inside a tight typed-array loop bounded by `a.length`.

### Do

Check the value at runtime so broken assumptions fail visibly
```typescript
const first = assertInvariant(items.at(0), "expected at least one item");
```

### Don't

Suppress nullability checks with `!` or `as T`
```typescript
const first = items.at(0)!;
const admin = users.find(isAdmin) as User;
```

---

## Domain constants in constants.ts

**Identifier:** `cs:code.constants.file`

Collect shared domain constants in `<domain>/constants.ts` as named plain values (including `Object.freeze(...)` and `as const` literals)—never default exports, functions, or types. Except: keep constants used by only one file inline in that file.

### Do

Export named plain or frozen values from the owning domain's `constants.ts`
```typescript
// features/pricing/constants.ts
export const TAX_RATE = 0.21;
export const CURRENCIES = Object.freeze(["USD", "EUR"] as const);
```

### Don't

Use a default export, scatter shared constants into implementation files, or mix in functions or types
```typescript
// Bad: non-constants and default exports in constants.ts
export default { TAX_RATE: 0.21 };
export const formatRetry = (n: number) => `Retry ${n}`;
export type Currency = "USD" | "EUR";
```

---

## Defensive fallbacks at external boundaries

**Identifier:** `cs:code.fallback.defensive`

Defensive fallbacks (`?? ""`, `?? 0`, `?? []`) at external API boundaries are correct even when the left side appears guaranteed. External contracts change, APIs have bugs, and types lie. Keep the fallback as runtime safety. When the `??` creates an untestable V8 branch, annotate with `v8 ignore` per `cs:testing.coverage.ignore_pragma` rather than removing the fallback. This does NOT apply to internal code where the guarantee is structural — there, the `??` is noise and an explicit assertion per `cs:code.assertion.non_null` is preferred.

### Do

Use defensive `??` fallbacks at external boundaries, even when the left side appears guaranteed.
```typescript
// Defensive — safe even if the upstream API contract changes
const name = response.headers.get("x-request-id") ?? "";
const retries = Number.parseInt(env.MAX_RETRIES ?? "3", 10);
```

### Don't

Trust external contracts with unsafe casts instead of defensive fallbacks.
```typescript
const name = response.headers.get("x-request-id") as string;
const retries = Number.parseInt(env.MAX_RETRIES as string, 10);
```

---

## One responsibility per function

**Identifier:** `cs:code.function.composition`

Each function must handle exactly one specific task. Complex operations must be broken down into smaller, single-purpose functions.

### Do

Define functions with a single, clear responsibility.
```typescript
const validateEmail = (email: string): boolean => {
  return /^[^@]+@[^@]+\.[^@]+$/.test(email);
};
```

Compose single-purpose functions to build complex logic.
```typescript
const validatePassword = (password: string): boolean => {
  return password.length >= 8;
};

const validateForm = (email: string, password:string): boolean => {
  return validateEmail(email) && validatePassword(password);
};
```

### Don't

Mix multiple responsibilities in a single function.
```typescript
const processUserData = (user: any) => {
  // Validates user data
  // Transforms the data
  // Saves to the database
  // Sends a notification
};
```

---

## Define functions near their use

**Identifier:** `cs:code.function.location`

Functions must be defined as close to their broadest point of use as possible. Shared utilities must be placed in a common location, and each function must serve a single feature or responsibility.

### Do

Place functions in the file or module where they are most broadly used. If a function is shared across multiple components or modules, place it in a common utility location.
```typescript
// utils/math.ts
export function calculateSum(a: number, b: number): number {
  return a + b;
}

// Used in multiple places
import { calculateSum } from './utils/math.js';

// For single-use functions, keep them close to their usage:
```

### Don't

Place functions far from where they are used, or in a generic location if only used in one place.
```typescript
// utils/validators.ts
export const validateUser = (user: User) => { ... }; // Only used in one component

// services/UserService.ts
import { validateUser } from '../utils/validators.js'; // Less ideal if only used here

// Don't mix unrelated functions in a single file:
```

---

## Pure functions by default

**Identifier:** `cs:code.function.purity`

Functions should be pure where possible. A pure function returns the same output for the same input and does not modify external state or perform I/O operations. If a function must perform side effects (e.g., I/O in CLI tools), it must be explicitly annotated and documented with the reason for impurity using the @note tag in TSDoc/JSDoc.

### Do

Create pure functions that rely only on their inputs to compute the output.
```typescript
const calculatePrice = (basePrice: number, taxRate: number): number => {
  return basePrice * (1 + taxRate);
};
```

Annotate and document impure functions that perform I/O or modify external state, explaining why impurity is necessary using @note.
```typescript
/**
 * Writes data to the file system.
 * @note - This function is impure - it modifies the file system.
 */
function writeOutputToFile(data: string, path: string) {
  fs.writeFileSync(path, data);
}
```

### Don't

Create impure functions without annotation or documentation.
```typescript
let total = 0;
const addToTotal = (value: number) => {
  total += value; // Modifies external state, not documented
};
```

Hide side effects in functions that appear pure.
```typescript
function getConfig() {
  // Reads from disk without annotation
  return fs.readFileSync('config.json');
}
```

---

## Name functions with a verb

**Identifier:** `cs:code.naming.function_verb`

Start function and method names with a verb that accurately describes what they do (`findPathToModule`, not `pathToModule`; `watchCalls`, not `openCalls` for a listener). If no single verb fits, split the function. Except: framework-mandated names (`Button`, `onChange`, `viteFinal`), lookup-map keys, and `with…` wrappers.

### Do

Use an accurate verb per responsibility; allow lookup-map keys and `with…` wrappers
```typescript
const watchCalls = (room: Room, onSeen: (calls: SeenCall[]) => void): CallWatch =>
  ({ room, stop: room.on("call.signal", onSeen) });
const startCall = (watch: CallWatch): Promise<Call> => watch.room.createCall();
const messages = { count: (n: number) => `${n} hosts` };
const withTooltip = (C: ComponentType) => { /* ... */ };
```

### Don't

Use a noun, a misleading verb, or a vague umbrella over several jobs
```typescript
const pathToModule = (name: string) => { /* ... */ };
// Bad: says "open", only subscribes to signals and returns a watcher
const openCalls = (room: Room, onSeen: (calls: SeenCall[]) => void): CallWatch =>
  ({ room, stop: room.on("call.signal", onSeen) });
// Bad: vague verb hiding list/start/join — split into honest functions
const manageCalls = (room: Room, action: "list" | "start" | "join") => { /* ... */ };
```

---

## Reusable types in types.ts

**Identifier:** `cs:code.types.file`

Collect types shared across multiple files in `<domain>/types.ts` as named exports (no default exports, values, or functions); keep single-file types inline. Except: framework-specific type files win (component props in `types.ts`, hook types in `hooks/types.ts`, shared test/story types in `testing/types.ts`).

### Do

Keep shared domain types in `<domain>/types.ts` and single-file types inline
```
features/pricing/
├── index.ts
├── types.ts            # shared pricing types (named exports)
├── calculatePrice.ts
└── calculatePrice.test.ts
```

### Don't

Declare shared types inside an implementation file, use default exports, or dump unrelated domains into one root `types.ts`
```typescript
// Bad: shared type exported from an implementation file
// calculatePrice.ts
export type Currency = "USD" | "EUR";
```

---
