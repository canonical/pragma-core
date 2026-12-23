# @canonical/summon-application

Summon generators for scaffolding application structure: full applications, domains, pages, and wrappers. Each generator's templates are the source of truth for the code it produces.

## Generators

### `summon application/svelte <name>`

Scaffolds a SvelteKit application, the counterpart of `application/react`:
the same pages (home, guide, catalog, account, login, contact and a three-page
dashboard), components (`TopBar`, `ApplicationShell` with the design system's
`SideNavigation`, `CanonicalLogo`, `CodeMessage`, `ExampleComponent`,
`LazyComponent`), messages and stories, in Svelte idioms: route groups for the
layouts, `load` for data, form actions and streamed promises. Server rendering
uses adapter-node; `--rendering spa` builds a client-only app with adapter-static
and a `200.html` fallback. `--intl` adds English, French and Arabic,
`--no-forms` swaps the form package for native controls and omits the contact
page, and `--no-app-shell` omits the shell and the dashboard. Use
`--framework svelte` with the page, domain and wrapper generators for SvelteKit
output.

The theme and language selectors apply on change; without JavaScript each is a
form that posts to `/preferences` or `/language`, which set the cookie (not
`httpOnly`) and return to a same-origin referer. Every other form posts to its
page's action without JavaScript. Blocks the Svelte design system does not ship
yet (`SidePanel`, `Card`, `Tile`, `Timeline`, `InlineCode`, `Icon`) render their
markup with stylesheets copied from the React packages.

GraphQL and Relay are not included: `--relay` is a React-only option, and
Svelte requests are rejected.

```bash
summon application/svelte my-app --intl
summon application/svelte my-app --rendering spa
```

#### Svelte or SvelteKit

Use **SvelteKit** (`summon application/svelte`) when building a standalone
application. Do not use SvelteKit for a shareable package published for
consumption in other projects: publishable Svelte libraries should target plain
Svelte (`@sveltejs/package`) with
`summon package --type=library --framework=svelte`
([`@canonical/summon-package`](../package/)) and `summon component svelte`
([`@canonical/summon-component`](../component/)), so consumers are not coupled
to SvelteKit's routing or runtime.

### `summon application/react <name>`

Scaffolds a complete React application with routing, Storybook, starter domains and an application shell with a dashboard — server-rendered by default, on Bun or on Node with Express, or client-only with `--rendering spa`.

```bash
summon application/react my-app
summon application/react --server express my-app
summon application/react --no-demo my-app
summon application/react --no-forms my-app
summon application/react --no-app-shell my-app
summon application/react --intl my-app
summon application/react --relay my-app
summon application/react --rendering spa my-app
```

Produces (with the default answers; the comments name the answers that add or
remove each part):

```
my-app/
├── .storybook/
│   ├── main.ts
│   ├── preview.ts
│   └── decorators/
│       ├── withRouter.tsx    # Hash-based router decorator
│       └── index.ts
├── patches/                  # bun dependency patches (--relay only, standalone apps only)
├── src/
│   ├── client/
│   │   ├── entry.tsx         # The browser entry, step by step (createRoot with --rendering spa)
│   │   ├── entry.test.tsx    # Hydrates the server's HTML with the real entry (omitted with --rendering spa)
│   │   └── readInitialData.ts # What the server embedded (omitted with --rendering spa)
│   ├── server/               # (omitted with --rendering spa)
│   │   ├── renderPage.tsx    # resolveRoute, warmRoute, then the streamed document
│   │   ├── readOrigin.ts     # ORIGIN, read and checked once at start
│   │   ├── handlePreferenceForm.ts
│   │   ├── server.bun.ts     # Development server (server.express.ts with --server express)
│   │   └── preview.bun.ts    # Preview server (preview.express.ts with --server express)
│   ├── sitemap/              # The sitemap step (omitted with --rendering spa)
│   ├── domains/              # Each with an index.ts barrel and its own #domains/<name> alias
│   │   ├── marketing/        # HomePage, and GuidePage in the demo
│   │   ├── account/          # AccountPage, LoginPage behind the page guard (omitted with --no-demo)
│   │   ├── contact/          # ContactPage (omitted with --no-forms or --no-demo)
│   │   ├── dashboard/        # Overview, Instances, Settings on the application shell (omitted with --no-app-shell or --no-demo)
│   │   └── catalog/          # CatalogPage, ProductList, ProductCard (--relay only; omitted with --no-demo)
│   ├── lib/                  # One barrel, imported as #lib
│   │   ├── TopBar/           # The app's name and the navigation, above every page
│   │   ├── Navigation/
│   │   ├── ThemeSelector/
│   │   ├── LocaleSelector/   # (--intl only)
│   │   ├── ApplicationShell/ # ApplicationLayout + SideNavigation (omitted with --no-app-shell)
│   │   ├── RouterLink/       # Router navigation for design-system links (omitted with --no-app-shell)
│   │   ├── CanonicalLogo/    # The side navigation's brand (omitted with --no-app-shell)
│   │   ├── LoadingMessage/
│   │   ├── CodeMessage/
│   │   ├── ExampleComponent/
│   │   └── LazyComponent/
│   ├── i18n/                 # Locale config, message catalogs (--intl only)
│   ├── relay/                # Environments and network on relay-runtime-network, mock schema (--relay only)
│   ├── styles/
│   ├── testing/              # Providers, route stubs and jsdom stubs the tests share
│   ├── routes.tsx            # Route map, middleware, RouterRegister (with the context type under --relay)
│   ├── Shell.tsx             # The application inside #root, on both sides
│   ├── types.ts              # The page's initial data (omitted with --rendering spa)
│   └── vite-env.d.ts
├── biome.json                # Excludes **/__generated__ under --relay
├── index.html
├── package.json
├── relay.config.json         # (--relay only)
├── schema.graphql            # The GraphQL schema, written by hand (--relay only)
├── tsconfig.json
└── vite.config.ts
```

Every file starts with the generator's stamp, written by the host's stamp
transform in the comment syntax of its type:
`// Scaffolded by @canonical/summon-application:application/react v<version>`
in TypeScript, `/* … */` in CSS, `<!-- … -->` in HTML and Markdown, `# …` in
`.gitignore`, `.browserslistrc` and `schema.graphql`. JSON has no comment
syntax and takes none, as in the other generators; neither do the empty
`.gitkeep` placeholders, `public/robots.txt`, which is served as it is, or the
dependency patches, which are carried byte for byte.

Form components are ON by default: the contact domain and its `contactRoutes` wiring in `routes.tsx` ship unless `--no-forms` is passed.

#### `--server bun|express`: the server stack

Bun by default. One stack is scaffolded: `--server bun` writes
`src/server/server.bun.ts` and `preview.bun.ts` and the `dev:bun` /
`preview:bun` scripts; `--server express` writes the `.express.ts` pair, the
`dev:express` / `preview:express` scripts, and the `express`, `@types/express`
and `tsx` dependencies in place of `bun-types`. Both run the same steps —
preference forms, sitemap, page — over a Fetch `Request`, the Express pair
through `toFetchRequest` and `sendFetchResponse` from
`@canonical/react-ssr/server`, so the pages, statuses and redirects are the
same. The flag is asked only when rendering on the server.

#### `--no-demo`: without the demo pages

On by default. `--no-demo` leaves out the demo: the guide page, the account
and login pages and the page guard that bounces `/account` to `/login` (there
is no separate flag for authentication), and the example domains the other
answers add — the catalog (`--relay`), the contact form (`--forms`) and the
dashboard (`--app-shell`). What those answers chose stays: the Relay
environments, network and mock schema, the form stylesheet and dependency,
the translations, and the application shell, which then frames the home page
with one side navigation entry instead of the dashboard. The application keeps
its home page, the `/home` redirect, the not-found page, and an empty
`middleware` list in `src/routes.tsx`; the generated README shows how to add a
page guard there and how to send a token or cookies with requests to the
graph.

#### `--no-app-shell`: the application shell and its dashboard

On by default. Every page sits under a top bar — the app's name, one link per
area of the scaffold, and the theme selector (with `--intl`, the language
selector too; both apply on change, and post a form without JavaScript) — as an
outer router wrapper the public pages' constrained
column nests inside. Under the same bar the dashboard at `/dashboard` takes a
second layout: `ApplicationShell`, the design system's `ApplicationLayout` with
its `SideNavigation`, and each of its three pages renders `ViewLayout` and
`ContentLayout` inside it — an overview with status tiles, release cards and an
activity feed, an instances page with a details aside and a create side panel,
and a settings page with a form and a confirm modal. The side navigation and
the breadcrumbs are two views of one tree of navigation items, so a page never
states its own position; `RouterLink` lets design-system components that
render their own links navigate through the router. Its sample data is
modelled on LXD.

`--no-app-shell` keeps the top bar and the public pages and omits the shell,
the dashboard domain, `RouterLink`, `CanonicalLogo` and the
`@canonical/react-ds-app`, `ds-types` and `ds-utils` dependencies. Without
`--forms` the dashboard keeps its pages and drops its forms: the instances page
lists and inspects instances without creating one, and the settings page keeps
its danger zone. Without `--intl` the dashboard's labels and sample data are
English.

#### `--intl`: internationalisation

Off by default. `--intl` adds locale negotiation (cookie > `Accept-Language` >
default), per-locale message catalogs for `en`/`fr`/`ar` under `src/i18n/`, a
`LocaleSelector` in the chrome, the Storybook locale toolbar and its `withI18n`
decorator, and translated copy across every page. Under `--rendering spa` the same
negotiation runs in the browser (cookie, then `navigator.languages`) because no
server saw the request.

#### `--rendering spa`: client-only, no SSR layer

Off by default — a scaffolded app server-renders. `--rendering spa` is subtractive: it
emits a strict subset of the default tree, and nothing that is SPA-only.

Omitted:

- `src/server/` — the page step, the preference forms, the origin check, and
  the development and preview servers.
- `src/sitemap/` — `/sitemap.xml` is a server-rendered route.
- `src/types.ts`, `src/client/readInitialData.ts` and the hydration test: the
  browser entry renders with `createRoot` and reads no server records.
- Under `--relay`, `createServerEnvironment`, the server's half of the
  Relay layer.
- The `dev:*`, `preview:*` and `build:server` scripts, `--ssrManifest` on
  `build:client`, and the `express`, `@canonical/react-ssr`, `@types/express`,
  `tsx` and `bun-types` dependencies.

Kept: the e2e suite. Its harness spawns a script and polls HTTP — `vite` and
`vite preview` are servers too — so the suite keeps its two non-SSR cells and
`bun run test:e2e` still covers `dev` and `preview`.

**What a SPA gives up.** The client router still performs the page guard's
redirect, the `/home` redirect and the not-found route. What is lost is the
HTTP status on a *cold* request — no 404, 301 or 302 from a server — plus
`/sitemap.xml` and the server-painted first paint (`<html lang dir>` and the
cookie-derived theme class), so expect a brief default theme/locale flash.
With `--relay` the catalog page suspends and fetches on first render. Static
hosting needs a history-API fallback the scaffold does not configure.

#### `--relay`: Relay (GraphQL) data layer

Off by default. `--relay` adds:

- **`src/relay/`** — the environments and the network they share, built on
  `relay-runtime-network` (pinned at its release, with no patch).
  `createNetwork` uses the library's `httpExecutor` and `urlMiddleware` when
  `VITE_GRAPHQL_URL` is set, and its `localGraphExecutor` against the
  executable mock schema (`schema.ts`, over the root `schema.graphql`)
  otherwise, so the app runs with zero backend. On the server,
  `createServerEnvironment` adds the library's replay collector; only the
  responses it captured cross to the browser, where `createEnvironment`
  answers the first operations from them through the library's hydrated
  replay executor, so the first render fetches nothing.
- **The router's context** — the environment is created in each entry and
  passed to the router as `context` (typed on `RouterRegister`); a route's
  `warm` fetches into it and cancels its fetch when its signal aborts. On the
  server, `warmRoute` waits for it.
- **Generated artifacts beside each query** — the compiler writes
  `__generated__/` next to the queries that need it; it is ignored by git and
  excluded in the application's own `biome.json`. The `pre` scripts compile
  before every build, check, test and Storybook run, and `dev` runs the
  compiler's watcher and the server as two named processes.
- **`src/domains/catalog/`** (with the demo) — an example domain wiring
  `useLazyLoadQuery` (`ProductList`) and a colocated `useFragment`
  (`ProductCard`) behind the canonical Suspense + `ErrorBoundary` pairing,
  with Storybook stories mocked via `@canonical/storybook-addon-relay` and
  component tests against both the local schema and `relay-test-utils`.
- **`patches/` + `"patchedDependencies"`** — emitted only for STANDALONE
  apps. bun resolves `patchedDependencies` paths from the workspace root, so
  when the target path is inside a bun workspace (detected by walking up for
  a `package.json` whose `workspaces` globs cover the app) the workspace root
  owns patching and the scaffold emits neither the `patches/` directory nor
  the `patchedDependencies` block — an app-local block there would abort
  `bun install` with "Couldn't find patch file". A standalone app cannot
  inherit anyone's `patches/`, so two bun patches ship with the scaffold:
  `react-relay@21.0.1` (cjs-module-lexer export hints so named imports
  survive Node SSR externalisation) and `relay-runtime@21.0.1` (real runtime
  bindings for type-only names the compiler artifacts import as values —
  `ConcreteRequest`, `ReaderFragment`, `FragmentRefs`).

### `summon domain <name>`

Creates a domain folder under `src/domains/` with a `MainPage` and a `routes.ts` barrel.

```bash
summon domain billing
```

Produces:

```
src/domains/billing/
├── MainPage.tsx    # Page component rendering <Head>
└── routes.ts       # Route barrel with example route entry
```

After generating, import the domain routes in `src/routes.tsx` and wire them with `group()`:

```tsx
import billingRoutes from "./domains/billing/routes.js";

const [billing] = group(publicLayout, [billingRoutes.billing] as const);
```

### `summon page <domain>/<name>`

Adds a page component to an existing domain. It writes one new file and edits nothing else: routing the page stays a hand edit, so the domain's `routes.ts` and `src/routes.tsx` only ever contain what you wrote.

```bash
summon page invoices/detail
```

Produces:

```
src/domains/invoices/
└── DetailPage.tsx   # New page component
```

The argument is exactly two segments, the domain and then the page name in kebab-case (`order-lines` makes `OrderLinesPage.tsx`); the domain folder already carries the domain's name, so the file is `DetailPage.tsx`, not `InvoicesDetailPage.tsx`. The generator refuses to run when the domain does not exist (create it first with `summon domain <name>`) or when the page file already exists.

After writing the page, it prints what to add by hand. For `invoices/detail`, that starts with the import and a route entry for `src/domains/invoices/routes.ts` (the url is an example to adapt):

```ts
import DetailPage from "./DetailPage.js";

  detail: route({ url: "/invoices/detail", content: DetailPage }),
```

and ends with the wiring for `src/routes.tsx`, where the comments stand for what the app names itself:

```tsx
import invoicesRoutes from "./domains/invoices/routes.js";
const [detail] = group(/* your wrapper() */, [invoicesRoutes.detail] as const);
const appRoutes = { /* …the routes already listed */ detail } as const;
```

The full guide printed at run time also shows a url with a `:param` and the page signature that reads `params`, and says where typed search parameters go (a Standard Schema as the route's `search`). Its route examples are type-checked against `@canonical/router-core` in this package's tests. The page and the guide are rendered from the generator's `.ejs` templates.

`--undo` deletes the page file. It touches nothing else, because the generator changed nothing else; remove any lines you pasted by hand yourself.

### `summon wrapper <name>`

Creates a layout wrapper component under `src/lib/`.

```bash
summon wrapper sidebar
```

Produces:

```
src/lib/SidebarLayout/
├── SidebarLayout.tsx   # Layout component with children prop
└── index.ts            # Barrel export
```

Use the layout component in a `wrapper()` call in `routes.tsx`:

```tsx
// After adding `export { default as SidebarLayout } from "./SidebarLayout/index.js";`
// to src/lib/index.ts:
import { SidebarLayout } from "#lib";

const sidebarWrapper = wrapper({
  id: "sidebar",
  component: ({ children }) => <SidebarLayout>{children}</SidebarLayout>,
});
```

## Conventions

The generators enforce these conventions:

### File structure

```
src/
├── client/                 # Browser entry (hydration; createRoot with --rendering spa)
├── server/                 # The page step and one server stack — omitted with --rendering spa
├── domains/                # Feature domains
│   ├── marketing/
│   │   ├── HomePage.tsx
│   │   ├── GuidePage.tsx
│   │   └── routes.ts
│   ├── account/
│   │   ├── AccountPage.tsx
│   │   ├── LoginPage.tsx
│   │   └── routes.ts
│   ├── contact/            # Omitted with --no-forms
│   │   ├── ContactPage.tsx
│   │   └── routes.ts
│   └── catalog/            # When --relay is enabled
│       ├── CatalogPage.tsx
│       ├── ProductList.tsx
│       ├── ProductCard.tsx
│       ├── ErrorBoundary.tsx
│       └── routes.ts
│   └── dashboard/          # Omitted with --no-app-shell
│       ├── DashboardLayout.tsx
│       ├── DashboardBreadcrumbs.tsx
│       ├── OverviewPage.tsx
│       ├── InstancesPage.tsx
│       ├── SettingsPage.tsx
│       ├── hooks/useDashboardNavigation.ts
│       └── routes.ts
├── lib/                    # Shared components
│   ├── TopBar/             # Above every page
│   ├── Navigation/
│   ├── ApplicationShell/   # Omitted with --no-app-shell
│   └── RouterLink/         # Omitted with --no-app-shell
├── relay/                  # When --relay is enabled
│   ├── createEnvironment.ts       # The page's environment in the browser
│   ├── createServerEnvironment.ts # One per request, capturing its responses
│   ├── createNetwork.ts    # The network on relay-runtime-network (local executor / HTTP)
│   └── schema.ts           # Executable mock schema (graphql-js) over the root schema.graphql
├── styles/                 # CSS
├── formatDocumentTitle.ts  # Appends the app name to every page's title
└── routes.tsx              # Root route map, middleware, type registration
```

### Naming

| Concept | Pattern | Example |
|---------|---------|---------|
| Page component | `{Name}Page.tsx` | `SettingsPage.tsx` |
| Layout component | `{Name}Layout.tsx` | `SidebarLayout.tsx` |
| Domain routes | `routes.ts` (not `.tsx`) | `src/domains/billing/routes.ts` |
| Root routes | `routes.tsx` | `src/routes.tsx` |
| Component folders | PascalCase | `src/lib/SidebarLayout/` |

### Route definitions

Routes are flat objects using `route()` from `@canonical/router-core`:

```ts
const routes = {
  invoices: route({
    url: "/billing/invoices",
    content: InvoicesPage,
  }),
} as const;

export default routes;
```

- `content` receives the component directly (not a wrapper function)
- Pages render `<Head>` from `@canonical/react-head` for title and meta — one
  owner per document, so a layout or an entry never renders it
- No `fetch()` / `warm()` unless needed for cache warming
- No `.error` — use React error boundaries
- Route files are `.ts` (no JSX in route definitions)

### Storybook decorators

The generated application includes a `withRouter` decorator for stories that need a router context:

```tsx
import withRouter from "../decorators/withRouter.js";

const meta = {
  decorators: [withRouter()],
} satisfies Meta;
```

Pass custom routes when the story depends on specific route shapes:

```tsx
import { appRoutes } from "../../routes.js";

const meta = {
  decorators: [withRouter({ routes: appRoutes })],
} satisfies Meta;
```

The decorator uses `createHashRouter` from `@canonical/router-core`, which stores routes in `window.location.hash` — suitable for Storybook and static environments where no server handles URL paths.

### Wrappers

Wrapper components are standard React components with a `children` prop. They become routable wrappers via `wrapper()` + `group()` in `routes.tsx`:

```tsx
const layout = wrapper({
  id: "sidebar",
  component: ({ children }) => <SidebarLayout>{children}</SidebarLayout>,
});

const [invoices, payments] = group(layout, [
  billingRoutes.invoices,
  billingRoutes.payments,
] as const);
```

### Type registration

Register routes once in `routes.tsx` for global type inference:

```tsx
declare module "@canonical/router-react" {
  interface RouterRegister {
    routes: typeof appRoutes;
  }
}
```

This enables typed `<Link to="invoices">`, `router.navigate("invoices")`, and `router.buildPath("invoices")`.

## Open questions

Design decisions about the generated output that are not yet settled:

- **A `--rendering spa` app has no sitemap.** `/sitemap.xml` is a server-rendered route, so
  `--rendering spa` drops `src/sitemap/` entirely. The getters themselves are portable — a
  build step could write a static `public/sitemap.xml` and a static host would serve
  it fine — but that is new tooling nothing else needs, and keeping the renderer
  would hold `@canonical/react-ssr` as a dependency for otherwise-dead code.
  **Open:** whether SEO-facing SPAs should get a build-time sitemap emitter.

- **Pinned versions are fixed when the generator is released.** Generated apps pin the
  `@canonical/*` packages they depend on directly to the release line of the repository
  that publishes them (`resolvePragmaVersion` in `src/shared/versions.ts`). The
  pragma-web packages (`react-ds-global`, `router-core`, `styles`, …) take
  `^PRAGMA_WEB_VERSION`, the pragma-web release the React templates are written against,
  which Renovate keeps current; the Svelte templates take `^SVELTE_PRAGMA_WEB_VERSION`
  until they are reviewed against the newer release. The pragma-core packages (`biome-config`) take
  `^<installed generator version>`, since `@canonical/summon-application` is released in
  lockstep with them. No lookup happens at summon time, so scaffolding is offline and
  reproducible. Note `@canonical/design-tokens` is versioned separately and is *not*
  covered here (it arrives transitively via `@canonical/styles`). **Open:** whether to let
  users pin explicitly.

- **Two static-asset folders (`src/assets/` + `public/`).** The generated app ships both,
  and `.storybook/main.ts` lists `staticDirs: ["../src/assets", "../public"]` to match the
  `@canonical/react-ds-global` convention. The two serve different roles under Vite —
  `src/assets/` for assets *imported in code* (hashed/optimized, dropped if unused), `public/`
  for files referenced by fixed URL (favicon, `robots.txt`, served as-is, unhashed). **Open:**
  whether a scaffolded app genuinely needs both by default, or whether one (likely just
  `public/` for a favicon) is enough and `src/assets/` should be added only when the app
  actually imports an asset. Currently both ship with `.gitkeep` placeholders.
