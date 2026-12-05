# Application Conventions

The A1–A13 rules below describe the React application. Svelte applications use
SvelteKit's `src/routes` file-based routing, `+layout.svelte` layouts and
`<svelte:head>`, with the React application's pages, components and messages.
SSR uses adapter-node; SPA uses adapter-static with a `200.html` fallback and
no server actions. Layouts are route groups, the shell is the Canonical
`ApplicationLayout` with its `SideNavigation`, and i18n uses a per-layout
locale source. The page, domain and wrapper generators accept an
explicit `--framework svelte`; their default React mode refuses to run in a
SvelteKit application, including on undo, and names the flag to pass.
The first Svelte release omits GraphQL and Relay.

> From `@canonical/summon-application`
> Last updated: 2026-12-05

## Taxonomy Key

| Prefix | Domain | Description |
|--------|--------|-------------|
| `A1` | Structure | Top-level directory layout |
| `A2` | Domains | Feature domain organization |
| `A3` | Pages | Page component patterns |
| `A4` | Routes | Route definition patterns |
| `A5` | Wrappers | Layout wrapper patterns |
| `A6` | Middleware | Cross-cutting concern patterns |
| `A7` | SSR | Server-side rendering (the default; omitted with `--rendering spa`) |
| `A8` | Head | Document head management |
| `A9` | Navigation | Client-side navigation |
| `A10` | Types | Type registration and safety |
| `A11` | Data | Relay (GraphQL) data layer (when `--relay` is enabled) |
| `A12` | i18n | Locale negotiation and message catalogs (when `--intl` is enabled) |
| `A13` | Shell | The top bar and the application shell (the shell is omitted with `--no-app-shell`) |

---

## A1 — Structure

| ID | Rule | Gate |
|----|------|------|
| A1.1 | Client entry point lives in `src/client/` | `src/client/entry.tsx` exists |
| A1.2 | The server's steps live in `src/server/` (absent with `--rendering spa`) | `src/server/renderPage.tsx` exists unless `--rendering spa` |
| A1.3 | Feature domains live in `src/domains/` | `src/domains/` dir exists |
| A1.4 | Shared components live in `src/lib/` | `src/lib/` dir exists |
| A1.5 | Styles live in `src/styles/` | `src/styles/index.css` exists |
| A1.6 | Root route map lives at `src/routes.tsx` | `src/routes.tsx` exists |
| A1.7 | `src/formatDocumentTitle.ts` holds the document title template | file present |

### Application Layout

```
src/
├── client/
│   ├── entry.tsx               # A1.1  Browser entry, step by step
│   └── readInitialData.ts      #       What the server embedded
├── server/
│   ├── renderPage.tsx          # A1.2  The page step: resolve, warm, render
│   ├── server.bun.ts           # A7.2  Bun dev server (--server bun)
│   └── preview.bun.ts          # A7.2  Bun preview server
├── domains/                    # A1.3  Feature domains
│   ├── marketing/
│   │   ├── HomePage.tsx        # A3.1  Page component
│   │   ├── GuidePage.tsx       # A3.2  Page with params
│   │   └── routes.ts           # A4.1  Domain route barrel
│   └── account/
│       ├── AccountPage.tsx
│       ├── LoginPage.tsx
│       └── routes.ts
├── lib/                        # A1.4  Shared components
│   ├── Navigation/
│   └── SidebarLayout/
├── styles/                     # A1.5  CSS
│   ├── index.css
│   └── app.css
├── formatDocumentTitle.ts      # A1.7  Document title template
└── routes.tsx                  # A1.6  Root route map
```

---

## A2 — Domains

| ID | Rule | Gate |
|----|------|------|
| A2.1 | Each feature area has its own domain directory | `src/domains/{name}/` exists |
| A2.2 | Domain directories are lowercase or kebab-case | dirname matches `/^[a-z][a-z0-9-]*$/` |
| A2.3 | Each domain has a `routes.ts` barrel | `routes.ts` exists in domain dir |
| A2.4 | Domain routes barrel exports `default` | `export default routes` present |
| A2.5 | Domain route barrels are `.ts` not `.tsx` | extension is `.ts` |

### Domain Structure

```
src/domains/billing/
├── MainPage.tsx          # Default page (created by summon domain)
├── InvoicesPage.tsx      # Additional pages (created by summon page)
├── PaymentsPage.tsx
└── routes.ts             # Route barrel
```

---

## A3 — Pages

| ID | Rule | Gate |
|----|------|------|
| A3.1 | Page components use `Page` suffix | name matches `*Page` |
| A3.2 | Page components are PascalCase | name matches `/^[A-Z][a-zA-Z0-9]*Page$/` |
| A3.3 | Page components are default exports | `export default function` present |
| A3.4 | Page components render `<Head>` | `Head` import and element present |
| A3.5 | Page components return `ReactElement` | return type annotated |
| A3.6 | Pages receive `params` and/or `search` from the router, not `data` | no `data` prop |
| A3.7 | Each page lives in its own file | one component per file |

### Page Pattern

```tsx
import { Head } from "@canonical/react-head";
import type { ReactElement } from "react";

export default function InvoicesPage(): ReactElement {
  return (
    <section aria-labelledby="invoices-title">
      <Head title="Invoices" />
      <h1 id="invoices-title">Invoices</h1>
    </section>
  );
}
```

### Page with Params

```tsx
export default function GuidePage({
  params,
}: { params: { slug: string } }): ReactElement {
  return (
    <section aria-labelledby="guide-title">
      <Head title={params.slug} />
      <h1 id="guide-title">{params.slug}</h1>
    </section>
  );
}
```

---

## A4 — Routes

| ID | Rule | Gate |
|----|------|------|
| A4.1 | Routes use `route()` from `@canonical/router-core` | import present |
| A4.2 | Routes pass components directly to `content` | `content: PageComponent` (not `content: () => <Page />`) |
| A4.3 | Route files are `.ts` not `.tsx` (no JSX in route definitions) | extension is `.ts` |
| A4.4 | Route objects use `as const` assertion | `as const` present |
| A4.5 | `warm()` is fire-and-forget — it does not return data | no data threading |
| A4.6 | No `.error` on routes — use React error boundaries | no `error` property |
| A4.7 | Search params use Standard Schema validation (`~standard`) | schema protocol used |

### Route Definition Pattern

```ts
import { route } from "@canonical/router-core";
import InvoicesPage from "./InvoicesPage.js";
import PaymentsPage from "./PaymentsPage.js";

const routes = {
  invoices: route({
    url: "/billing/invoices",
    content: InvoicesPage,
  }),
  payments: route({
    url: "/billing/payments",
    content: PaymentsPage,
  }),
} as const;

export default routes;
```

---

## A5 — Wrappers

| ID | Rule | Gate |
|----|------|------|
| A5.1 | Layout components use `Layout` suffix | name matches `*Layout` |
| A5.2 | Layout components live in `src/lib/{Name}Layout/` | directory exists |
| A5.3 | Layout components accept `children` prop | `children: ReactNode` in props |
| A5.4 | Wrapper composition uses `wrapper()` + `group()` | calls present in `routes.tsx` |
| A5.5 | Layout components have barrel `index.ts` | barrel exists |

### Wrapper Wiring Pattern

```tsx
// routes.tsx
import { SidebarLayout } from "#lib";

const sidebarWrapper = wrapper({
  id: "sidebar",
  component: ({ children }) => <SidebarLayout>{children}</SidebarLayout>,
});

const [invoices, payments] = group(sidebarWrapper, [
  billingRoutes.invoices,
  billingRoutes.payments,
] as const);
```

---

## A6 — Middleware

| ID | Rule | Gate |
|----|------|------|
| A6.1 | Cross-cutting concerns use middleware, not per-route logic | middleware function defined |
| A6.2 | Middleware transforms routes via `RouteMiddleware` type | type annotation present |
| A6.3 | Middleware wraps `warm`, not `content` | warm wrapping used |
| A6.4 | Auth redirects use `redirect()` from router-core | `redirect()` call present |

---

## A7 — SSR

Present unless the application is scaffolded with `--rendering spa`, which omits the
whole server layer. A `--rendering spa` app has no `src/server/`, no `/sitemap.xml`, and
no server-painted first paint; its client entry mounts with `createRoot`
rather than `hydrateRoot`.

| ID | Rule | Gate |
|----|------|------|
| A7.1 | One server stack is scaffolded: Bun (`--server bun`, the default) or Node with Express (`--server express`) | only one stack's `server.*.ts` / `preview.*.ts` |
| A7.2 | Each server is a readable list of steps, each answering a Fetch `Request` or passing it on; Express wraps them with `toFetchRequest` / `sendFetchResponse` | steps chained with `??` |
| A7.3 | `renderPage` creates the request's router (no adapter) and runs `resolveRoute` then `warmRoute` from `@canonical/router-core`, then streams the document with `JSXRenderer` | both steps called |
| A7.4 | The development servers use Vite middleware mode for HMR | `createViteServer` with `middlewareMode` |
| A7.5 | The site's origin comes from `ORIGIN`, read and checked once at start by `readOrigin`, never from the request's `Host` | `readOrigin(process.env.ORIGIN, port)` |
| A7.6 | `Shell` (`src/Shell.tsx`) is the application inside `#root`; the server renders it and the browser hydrates it with the same props | one component, both sides |
| A7.7 | Production uses platform adapters (Vercel, Cloudflare), not dev servers | servers are dev-only |
| A7.8 | The theme and language selectors are forms posting to `/preferences` and `/language`, with Apply in `<noscript>`; one handler answers them in every server, setting the cookie (never `HttpOnly`) and redirecting 303 to a same-origin referer | `handlePreferenceForm` wired into each server |

---

## A8 — Head

| ID | Rule | Gate |
|----|------|------|
| A8.1 | Head management uses `@canonical/react-head` | `Head` import present |
| A8.2 | `<Head>` rendered by every page component | element present per page |
| A8.3 | One owner per document: only a route's content renders `<Head>`, never a layout or an entry | no `<Head>` outside route content |
| A8.4 | `HeadProvider titleTemplate={formatDocumentTitle}` wraps the app in `Shell`, which both entries render | provider present |
| A8.5 | The application name lives in `src/formatDocumentTitle.ts`, not in page titles | pages pass a bare title |
| A8.6 | The HTML shell carries no `<title>` unless `--rendering spa` | `index.html` yields to the page |
| A8.7 | The shell owns only tags no page declares — the server emits its head tags first, so a page's copy of one would lose | no overlap between `index.html` and `<Head>` |
| A8.8 | Head is separate from the router — no router dependency | no router imports in head |

---

## A9 — Navigation

| ID | Rule | Gate |
|----|------|------|
| A9.1 | Links use `<Link>` from `@canonical/router-react` | `Link` import present |
| A9.2 | Navigation is by route name, not by path | `to="routeName"` pattern |
| A9.3 | Params and search are typed via route definition | TypeScript validates |
| A9.4 | Client router uses `createBrowserRouter` | factory call present |
| A9.5 | `useBlocker()` for navigation blocking on dirty forms | hook used when needed |
| A9.6 | `setSearchParams()` for search param mutation | method used for filters/pagination |

---

## A10 — Types

| ID | Rule | Gate |
|----|------|------|
| A10.1 | Routes registered via `declare module` augmentation | augmentation present in `routes.tsx` |
| A10.2 | `AppRoutes` type exported from `routes.tsx` | type export present |
| A10.3 | No `as` casts in route or page code | zero cast count |
| A10.4 | No `@ts-ignore` or `@ts-expect-error` in generated code | zero suppression count |

---

## A11 — Data (Relay)

Present only when the application is scaffolded with `--relay`.

| ID | Rule | Gate |
|----|------|------|
| A11.1 | The Relay layer lives in `src/relay/` (environments, network, mock schema), built on `relay-runtime-network` | `src/relay/createEnvironment.ts` exists |
| A11.2 | The network defaults to the local in-process mock schema; `VITE_GRAPHQL_URL` switches to an HTTP executor | `createNetwork` branches on the URL |
| A11.3 | Compiler artifacts are written beside each query in `__generated__/`, ignored by git and excluded in the application's own `biome.json`; `pre` scripts compile them, and `dev*` runs the compiler's watcher and the server as two named processes | `!**/__generated__` in `biome.json` |
| A11.4 | Data requirements are colocated: containers use `useLazyLoadQuery`, leaf components own their `useFragment`, parents just spread it | fragment per component |
| A11.5 | Query subtrees pair `Suspense` (pending state) with an `ErrorBoundary` (failure state) | both boundaries wrap the subtree |
| A11.6 | Data loads one way: a route's `warm` fetches into the environment the router gets as `context`, and cancels its fetch when its signal aborts | `context.environment` in `warm` |
| A11.7 | One environment per page in the browser; under `--rendering ssr`, one per request on the server, whose captured responses (never the store) are the only data that crosses to the browser | `readRecords()` embedded |
| A11.8 | The schema is `schema.graphql` at the project root, written by hand | `relay.config.json` points at it |

### ClientOnly (emitted, unused)

`src/lib/ClientOnly/` is emitted (and exported from the lib barrel) with the
demo's catalog when `--relay` is enabled and `--rendering spa` is not. It
defers `children` until after hydration. **Nothing in the scaffold renders
it**: the catalog page guards on `typeof document` plus a store `check()`,
which lets the server render the subtree when the route's `warm` already
filled the store. `ClientOnly` remains as a building block for subtrees that
genuinely cannot render server-side. Under `--rendering spa` it would be a
guaranteed no-op, so it is not emitted.

---

## A12 — i18n

Present only when the application is scaffolded with `--intl`.

| ID | Rule | Gate |
|----|------|------|
| A12.1 | Locale config and message catalogs live in `src/i18n/` (one module per locale, re-exported from a barrel) | `src/i18n/config.ts` exists |
| A12.2 | Negotiation is a pure function over sources — cookie first, then the language list — never a runtime branch | `negotiateLocale(config, sources)` call sites |
| A12.3 | The server negotiates from the request (cookie, `Accept-Language`) and embeds the result in the page's initial data; the client reuses it so hydration cannot mismatch | `renderPage` sets it, `readInitialData` reads it |
| A12.4 | Under `--rendering spa` the same negotiation runs client-side against `document.cookie` and `navigator.languages` | client entry negotiates directly |
| A12.5 | User-facing copy goes through `useTranslation()` under `--intl`. Developer-facing prose explaining the scaffold to whoever reads it stays as literals and out of the catalogs — the templates mark those passages | `t(...)` used for chrome and user copy |
| A12.6 | Storybook exposes a locale toolbar via the `withI18n` decorator, so stories render in any catalog | decorator registered |

---

## A13 — Shell

The top bar is always present; the application shell and the dashboard are
present unless the application is scaffolded with `--no-app-shell`.

| ID | Rule | Gate |
|----|------|------|
| A13.1 | Layouts are router wrappers applied with `group()` in `src/routes.tsx`; a page never renders its own frame | no layout markup in a page |
| A13.2 | Every page except the 404 sits under `topBarLayout`; under it a route takes exactly one page layout (`publicLayout` or `applicationLayout`) | each `group()` nests `topBarLayout` outside |
| A13.3 | Each page region is one `.surface` — the top bar, the public column, the shell, the 404 — never nested | one `surface` class per layout root |
| A13.4 | The application shell is `ApplicationShell` in `src/lib/`: the design system's `ApplicationLayout` with its `SideNavigation`, the page in `<main id="main-content">` | `ApplicationShell` renders both |
| A13.5 | A dashboard page renders `ViewLayout` then `ContentLayout` inside the shell, with one `<Head>` | `ViewLayout` > `ContentLayout` per page |
| A13.6 | The side navigation's tree is built once, by a hook in the domain (`useDashboardNavigation`); the breadcrumbs are projected from the same tree (`projectBreadcrumbs`), so a page never states its own position | one tree, two projections |
| A13.7 | Design-system components that render their own links take `RouterLink` as `LinkComponent`, so navigation goes through the router | `LinkComponent={RouterLink}` |
| A13.8 | A reader-facing string is stated once in a template, beside its catalog key, through the `msg`/`attr`/`str` helpers; with `--intl` it renders as a lookup, otherwise as English | no duplicated `intl` branches for plain strings |

---

## Quick Gate Checklist

Use this as a pass/fail gate for new domains and pages:

```
[ ] A1.3  Domain directory exists under src/domains/
[ ] A2.2  Domain name is lowercase or kebab-case
[ ] A2.3  Domain has routes.ts barrel
[ ] A3.1  Page components use Page suffix
[ ] A3.4  Page components render <Head>
[ ] A3.7  One page per file
[ ] A4.2  Content receives component directly
[ ] A4.3  Route files are .ts not .tsx
[ ] A4.5  No data threading through warm
[ ] A4.6  No .error on routes
[ ] A8.2  <Head> in every page
[ ] A8.3  No <Head> in a layout or an entry
[ ] A10.1 Routes registered via declare module
[ ] A10.3 No as casts
[ ] A13.2 Every page under topBarLayout, then one page layout
[ ] A13.5 Dashboard pages render ViewLayout then ContentLayout
```
