import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  GeneratorDefinition,
  LoadedTemplate,
  PromptDefinition,
} from "@canonical/summon-core";
import {
  loadTemplateSync,
  rawFile,
  template,
  withHelpers,
} from "@canonical/summon-core";
import {
  exec,
  exists,
  fail,
  flatMap,
  info,
  pure,
  sequence_,
  warn,
  when,
  writeFile,
} from "@canonical/task";
import { pickPackageManager } from "../../shared/packageManager.js";
import { packageVersion } from "../../shared/packageVersion.js";
import { validateAppPath } from "../../shared/validators.js";
import { resolvePragmaVersion } from "../../shared/versions.js";
import { findEnclosingWorkspaceRoot } from "../../shared/workspace.js";
import scaffoldedDomains from "./scaffoldedDomains.js";
import { textHelpers } from "./textHelpers.js";

export interface ApplicationReactAnswers {
  readonly appPath: string;
  readonly forms: boolean;
  readonly appShell: boolean;
  readonly intl: boolean;
  readonly rendering: "ssr" | "spa";
  /** The server stack; asked only when rendering on the server. */
  readonly server?: "bun" | "express";
  readonly relay: boolean;
  /** The demo pages; a caller that leaves it out keeps them. */
  readonly demo?: boolean;
  readonly runInstall: boolean;
}

const prompts: PromptDefinition[] = [
  {
    name: "appPath",
    type: "text",
    message: "Application directory name:",
    default: "my-app",
    positional: true,
    validate: validateAppPath,
    group: "Application",
  },
  // The router is NOT a prompt: it is always on (every template assumes it), so
  // a question that only ever accepted its default was a dead wizard step and,
  // worse, an unanswerable refusal — a default-`true` confirm can be made
  // explicit ONLY by negating it (`--no-router`), which the old cross-answer
  // guard then rejected, leaving `create application react` with no reachable
  // all-flags completion. SSR was retired alongside it for the same reason, but
  // the reason has since expired: `rendering` below IS the second answer SSR
  // lacked. It is a select rather than a revived confirm, so its explicit
  // spelling is a VALUE (`--rendering spa`) and never a negation — the shape
  // that made the old pair unanswerable. No cross-answer guard comes back.
  {
    name: "forms",
    type: "confirm",
    message: "Include form components?",
    default: true,
    group: "Application",
  },
  // The application shell: the design system's ApplicationLayout with its
  // SideNavigation. On by default. With the demo it frames a dashboard of
  // three pages; without it, the home page. `--no-app-shell` keeps the public
  // pages' column only.
  {
    name: "appShell",
    type: "confirm",
    message: "Include the application shell?",
    default: true,
    group: "Application",
  },
  {
    name: "intl",
    type: "confirm",
    message: "Include internationalisation?",
    default: false,
    group: "Application",
  },
  // A select, not a confirm: rendering is an axis with two answers, not a
  // capability you bolt on, and the wizard should show both. Note the frozen
  // covenant's flag array is compared index-wise
  // (kernel/spec/surfaceConformance.ts), and that order derives from this list.
  {
    name: "rendering",
    type: "select",
    message:
      "Rendering: ssr on a server, or spa in the browser only (no server layer, no sitemap)",
    choices: [
      {
        label: "ssr - server-side rendering (a Bun or Express server, sitemap)",
        value: "ssr",
      },
      {
        label: "spa - client-only single-page app (no server layer)",
        value: "spa",
      },
    ],
    default: "ssr",
    group: "Application",
  },
  // One server stack is scaffolded, not both: Bun by default, Node with
  // Express when asked. A select for the same reason as `rendering`: its
  // explicit spelling is a value. Asked only when there is a server.
  {
    name: "server",
    type: "select",
    message: "Server stack",
    choices: [
      { label: "bun - Bun.serve (the default)", value: "bun" },
      { label: "express - Node and Express", value: "express" },
    ],
    default: "bun",
    when: (answers) => answers.rendering !== "spa",
    group: "Application",
  },
  {
    name: "relay",
    type: "confirm",
    message: "Include a Relay (GraphQL) data layer with a local mock schema?",
    default: false,
    group: "Application",
  },
  // The demo content: the account and login pages with their page guard, the
  // guide page, and the example domains the other answers add (catalog,
  // contact, dashboard). On by default; `--no-demo` keeps the home page and
  // the infrastructure every other answer chose.
  {
    name: "demo",
    type: "confirm",
    message:
      "Include the demo (login and account pages, page guard, catalog, contact and dashboard examples)?",
    default: true,
    group: "Application",
  },
  {
    name: "runInstall",
    type: "confirm",
    message: "Install dependencies now?",
    default: true,
    group: "Application",
  },
];

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const templatesDir = path.join(__dirname, "templates");

/** Resolve a path inside the templates directory. */
const src = (templatePath: string) => path.join(templatesDir, templatePath);

/**
 * Carried templates, read on first `generate()` and cached by path — never at
 * module eval, so importing the generator costs no filesystem work.
 */
const templateCache = new Map<string, LoadedTemplate>();
function load(templatePath: string): LoadedTemplate {
  let loaded = templateCache.get(templatePath);
  if (!loaded) {
    loaded = loadTemplateSync(src(templatePath));
    templateCache.set(templatePath, loaded);
  }
  return loaded;
}

export const generator: GeneratorDefinition<ApplicationReactAnswers> = {
  meta: {
    name: "application/react",
    displayName: "@canonical/summon-application:application/react",
    description:
      "Scaffold a complete React application with routing, and either server-side rendering or a client-only SPA",
    version: packageVersion(),
    help: `Creates a full React application with:
  - Vite build + dev server
  - Server-side rendering — the default --rendering ssr — on one server
    stack: Bun (--server bun, the default) or Node with Express
    (--server express); --rendering spa omits the whole server layer
  - Routing with @canonical/router-core, the server answering each request
    with resolveRoute and warmRoute
  - Head management with @canonical/react-head (SSR-visible <title>/<meta>)
  - A home page, and the demo pages: a guide, account and login pages behind
    a page guard (on by default; omit with --no-demo, which also omits the
    example domains below)
  - Contact domain with form components (on by default; omit with --no-forms)
  - An application shell — the design system's ApplicationLayout and
    SideNavigation — around a three-page dashboard at /dashboard with the
    demo, or around the home page without it (on by default; omit with
    --no-app-shell)
  - Relay (GraphQL) data layer on relay-runtime-network with a local mock
    schema, the router's context environment, catalog example domain, and
    Storybook mocking (when --relay is enabled)
  - A top bar on every page with the navigation and the theme selector
  - ExampleComponent, LazyComponent, LoadingMessage, CodeMessage
  - Storybook with router decorator
  - Biome + TypeScript configuration

Routing is always included. Rendering is a choice: ssr (the default) or spa,
which omits the server layer entirely — no src/server/, no sitemap, no
express/tsx/bun-types. Under spa the client router still handles redirects
and the not-found route, but a cold request gets no 302/301/404 HTTP status
and no server-painted first paint, so expect a brief default theme/locale
flash. A static host will need a history-API fallback.`,
    examples: [
      "summon application/react my-app",
      "summon application/react --no-forms my-app",
      "summon application/react --no-app-shell my-app",
      "summon application/react --relay my-app",
      "summon application/react --rendering spa my-app",
      "summon application/react --no-forms --relay my-app",
      "summon application/react --server express my-app",
      "summon application/react --no-demo my-app",
    ],
  },

  prompts,

  generate: (answers) => {
    // One axis, one boolean. The templates gate on `spa`, not on the answer
    // string, so the prompt's shape is not their concern.
    const spa = answers.rendering === "spa";
    // The server stack, and the remaining answers under the names the file
    // list below reads.
    const server = answers.server === "express" ? "express" : "bun";
    const { forms, appShell, intl, relay } = answers;
    // A caller that leaves `demo` out keeps the demo, as the prompt's
    // default does.
    const demo = answers.demo !== false;
    // The app path is a directory path, not a route path — keep it as given
    // (absolute or relative), only trimming surrounding whitespace and any
    // trailing slash.
    const appPath =
      (answers.appPath || "my-app").trim().replace(/\/+$/, "") || "my-app";

    // The package name is the final path segment. For "." / "" / "/" (scaffold
    // into the current dir) basename gives "."/"" — resolve against the real
    // directory so the name is the actual folder name. Then slugify to an
    // npm-safe form (lowercase, safe chars).
    const rawName = path.basename(path.resolve(appPath));
    const name = rawName
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[._-]+|[._-]+$/g, "");

    if (!name) {
      return fail({
        code: "APP_NAME_INVALID",
        message:
          `Could not derive a valid application name from path "${appPath}". ` +
          "Pass an explicit directory name (lowercase letters/digits).",
      });
    }

    const dest = (...segments: string[]) => path.join(appPath, ...segments);
    // A file written as it is stored. It is an ordinary write, so the host's
    // stamp transform gives it the "Scaffolded by" first line its type takes
    // (see `applyStamp`), as every other file the generator writes.
    const copy = (filePath: string) =>
      writeFile(dest(filePath), load(filePath).content);
    // A file carried byte for byte, never stamped: a dependency patch, which
    // the package manager applies as it is.
    const carry = (filePath: string) =>
      rawFile({
        source: src(filePath),
        content: load(filePath).content,
        dest: dest(filePath),
      });

    // Whether the app lands inside a bun workspace decides who owns dependency
    // patching: bun resolves `patchedDependencies` paths from the WORKSPACE
    // ROOT, so an app-local block inside a workspace aborts `bun install`
    // ("Couldn't find patch file") and leaves the workspace unlinked. Inside a
    // workspace the root owns patching and the scaffold emits no patches;
    // standalone apps get their own patches/ + patchedDependencies.
    const workspaceRoot = findEnclosingWorkspaceRoot(path.resolve(appPath));
    const standalone = workspaceRoot === null;

    // Guard BEFORE any network: refusing an existing destination is locally
    // decidable, so it must not wait on (or block behind) the npm lookup.
    // Every write's default undo is a delete, so overwrite-then-`--undo`
    // would destroy files the user owned before the run (the same guard
    // domain/wrapper apply).
    // `server` is asked only under ssr, so the answer validation skips it
    // under spa: check it here, whatever the rendering.
    if (
      answers.server !== undefined &&
      answers.server !== "bun" &&
      answers.server !== "express"
    ) {
      return fail({
        code: "APP_SERVER_INVALID",
        message: `Unknown server stack "${String(answers.server)}": choose bun or express.`,
      });
    }

    return flatMap(exists(appPath), (present) => {
      if (present) {
        return fail({
          code: "APP_DEST_EXISTS",
          message:
            `"${appPath}" already exists. Scaffolding over it would let ` +
            "--undo delete pre-existing files. Choose a different " +
            "directory or remove it first.",
        });
      }
      // Resolve the @canonical/* version ranges (pragma-web's and
      // pragma-core's release lines), then build the rest of the pipeline with
      // them baked into the template vars.
      return flatMap(resolvePragmaVersion(), (ranges) => {
        const vars = withHelpers({
          name,
          forms,
          appShell,
          intl,
          relay,
          spa,
          server,
          demo,
          // The domains this answer set scaffolds, each with its own import
          // alias in package.json.
          domains: scaffoldedDomains({ demo, relay, forms, appShell }),
          standalone,
          pragmaVersion: ranges.core,
          pragmaWebVersion: ranges.web,
          // a reader-facing string renders as a catalog lookup or as English
          ...textHelpers(intl),
        });
        // A template rendered to the path it is stored at, minus `.ejs`.
        const tpl = (filePath: string) =>
          template({
            source: src(`${filePath}.ejs`),
            dest: dest(filePath),
            vars,
          });

        // Detect an available package manager for both the (optional) install
        // step and the closing message, so the suggested commands reflect what's
        // actually on the machine.
        const pm = pickPackageManager();
        // Build the install task only when a package manager was actually found —
        // this narrows `pm` to non-null, so the install command never invents a
        // manager. `null` when we won't (or can't) install.
        const installTask =
          answers.runInstall && pm !== null
            ? sequence_([
                info(`Installing dependencies with ${pm}...`),
                exec(pm, ["install"], appPath),
              ])
            : null;
        // The closing command only names a package manager we actually found; if
        // none was detected we don't invent one (previously this suggested `bun`
        // even on a machine without bun), and instead point the user at the
        // package-manager step.
        const finalMessage = installTask
          ? `Application "${appPath}" created. Run \`cd ${appPath} && ${pm} run dev\` to start.`
          : pm
            ? `Application "${appPath}" created. Run \`cd ${appPath} && ${pm} install && ${pm} run dev\` to start.`
            : `Application "${appPath}" created. Install a package manager (bun, pnpm, npm, or yarn), then run \`cd ${appPath} && <pm> install && <pm> run dev\` to start.`;

        return sequence_([
          info(`Scaffolding React application in "${appPath}"...`),
          // The scaffolded package.json composes its scripts with `bun run`; on
          // a machine where another manager was detected, say so up front.
          when(
            pm !== null && pm !== "bun",
            warn(
              `Detected ${pm}, but the generated scripts use \`bun run\` — ` +
                "install bun to run the app's composite scripts.",
            ),
          ),
          // A server stack means nothing without a server. Only `express` can
          // be told apart from the default a host may fill in.
          when(
            spa && answers.server === "express",
            warn(
              "--server express is ignored with --rendering spa: a " +
                "client-only application has no server.",
            ),
          ),
          // The SPA arm trades away things SSR gives for free. Say so at
          // scaffold time rather than leaving it to the README.
          when(
            spa,
            info(
              "Client-only SPA: no src/server/ and no /sitemap.xml. The router " +
                `still handles ${demo ? "the page guard's redirect, " : ""}` +
                "the /home redirect and the " +
                "not-found route, but a cold request gets no 302/301/404 HTTP " +
                "status and no server-painted first paint (expect a brief " +
                "default theme/locale flash). Static hosting needs a " +
                "history-API fallback.",
            ),
          ),

          // The manifest, the README and the tool configuration
          tpl("package.json"),
          tpl("README.md"),
          tpl("biome.json"),
          tpl("tsconfig.json"),
          tpl("vite.config.ts"),
          // Icons delivery: design-system components fetch glyphs at runtime
          // from `/icons/<name>.svg#<name>`; the plugin serves them from
          // @canonical/ds-assets in dev and copies them into the client
          // build output (wired into plugins in vite.config.ts above).
          copy("vite-plugin-ds-icons.ts"),
          copy("vitest.config.ts"),
          tpl("vitest.setup.ts"),
          copy("vitest.e2e.config.ts"),
          // The Relay compiler's configuration and the schema it validates
          // queries against, written by hand at the project root.
          when(relay, copy("relay.config.json")),
          when(relay, copy("schema.graphql")),
          // index.html (the client-only arm titles the shell; the server arm
          // leaves the title to the page, which owns it)
          tpl("index.html"),
          // Stored as `gitignore.ejs` (no leading dot): npm strips a literal
          // `.gitignore` from published tarballs, so the dot is restored at
          // write time.
          template({
            source: src("gitignore.ejs"),
            dest: dest(".gitignore"),
            vars,
          }),
          // The app's browser floor, read by vite.config.ts to derive Lightning
          // CSS targets. Unlike `.gitignore` above, npm does not strip
          // `.browserslistrc` from tarballs, so the template keeps its dot.
          copy(".browserslistrc"),

          // E2e tests: each server script booted and fetched
          copy("test/e2e/serverHarness.ts"),
          tpl("test/e2e/servers.e2e.ts"),

          // Styles (the form stylesheet is imported only with forms)
          tpl("src/styles/index.css"),
          copy("src/styles/app.css"),

          // Document title template, shared by the shell and the Storybook
          // decorator so both compose page titles the same way.
          tpl("src/formatDocumentTitle.ts"),

          // The application inside #root, the same on the server and in the
          // browser, and the route map it renders
          tpl("src/Shell.tsx"),
          tpl("src/routes.tsx"),

          // The browser entry, written out step by step
          tpl("src/client/entry.tsx"),

          // The server (omitted by the client-only arm): the page and sitemap
          // steps, the preference forms, the origin check, and one server
          // stack's development and preview servers.
          ...(spa
            ? []
            : [
                tpl("src/types.ts"),
                tpl("src/client/readInitialData.ts"),
                tpl("src/client/readInitialData.test.ts"),
                // The hydration test: the server step's HTML, hydrated by the
                // real browser entry.
                tpl("src/client/entry.test.tsx"),
                tpl("src/server/renderPage.tsx"),
                tpl("src/server/renderPage.test.tsx"),
                tpl("src/server/handlePreferenceForm.ts"),
                tpl("src/server/handlePreferenceForm.test.ts"),
                copy("src/server/resolveReturnTo.ts"),
                copy("src/server/readOrigin.ts"),
                copy("src/server/readOrigin.test.ts"),
                copy("src/server/isClientAbort.ts"),
                copy("src/server/isClientAbort.test.ts"),
                copy(`src/server/server.${server}.ts`),
                copy(`src/server/preview.${server}.ts`),
                tpl("src/sitemap/getSitemapItems.ts"),
                copy("src/sitemap/renderSitemap.ts"),
                copy("src/sitemap/renderSitemap.test.ts"),
              ]),

          // Domain: marketing — the home page, and the guide page in the demo
          tpl("src/domains/marketing/HomePage.tsx"),
          when(demo, tpl("src/domains/marketing/GuidePage.tsx")),
          tpl("src/domains/marketing/routes.ts"),
          copy("src/domains/marketing/index.ts"),

          // Domain: account — the account and login pages behind the demo's
          // page guard
          ...(demo
            ? [
                tpl("src/domains/account/AccountPage.tsx"),
                tpl("src/domains/account/LoginPage.tsx"),
                copy("src/domains/account/routes.ts"),
                copy("src/domains/account/index.ts"),
              ]
            : []),

          // Lib: the application shell and what it needs — RouterLink, which
          // lets design-system components navigate through the router, and the
          // brand of the side navigation (when the app shell is on)
          ...(appShell
            ? [
                tpl("src/lib/ApplicationShell/ApplicationShell.tsx"),
                tpl("src/lib/ApplicationShell/ApplicationShell.test.tsx"),
                tpl("src/lib/ApplicationShell/ApplicationShell.stories.tsx"),
                copy("src/lib/ApplicationShell/types.ts"),
                copy("src/lib/ApplicationShell/styles.css"),
                copy("src/lib/ApplicationShell/index.ts"),
                copy("src/lib/RouterLink/RouterLink.tsx"),
                copy("src/lib/RouterLink/RouterLink.test.tsx"),
                copy("src/lib/RouterLink/index.ts"),
                tpl("src/lib/CanonicalLogo/CanonicalLogo.tsx"),
                copy("src/lib/CanonicalLogo/types.ts"),
                copy("src/lib/CanonicalLogo/styles.css"),
                copy("src/lib/CanonicalLogo/index.ts"),
              ]
            : []),

          // Domain: dashboard (the demo, with the app shell) — three pages
          // under the shell, one navigation tree the side navigation renders
          // and the breadcrumbs are projected from, and sample data
          ...(demo && appShell
            ? [
                ...[
                  "types.ts",
                  "constants.ts",
                  "DashboardLayout.tsx",
                  "DashboardBreadcrumbs.tsx",
                  "hooks/useDashboardNavigation.ts",
                  "OverviewPage.tsx",
                  "OverviewPage.test.tsx",
                  "InstancesPage.tsx",
                  "InstancesPage.test.tsx",
                  "SettingsPage.tsx",
                  "SettingsPage.test.tsx",
                ].map((file) => tpl(`src/domains/dashboard/${file}`)),
                ...[
                  "routes.ts",
                  "index.ts",
                  "projectBreadcrumbs.ts",
                  "projectBreadcrumbs.test.ts",
                  "selectRelativeTime.ts",
                  "selectRelativeTime.test.ts",
                  "styles.css",
                  "hooks/index.ts",
                  "hooks/types.ts",
                ].map((file) => copy(`src/domains/dashboard/${file}`)),
              ]
            : []),

          // Domain: contact (the demo, with forms)
          ...(demo && forms
            ? [
                tpl("src/domains/contact/ContactPage.tsx"),
                copy("src/domains/contact/routes.ts"),
                copy("src/domains/contact/index.ts"),
              ]
            : []),

          // The Relay data layer (with --relay): the browser and server
          // environments on relay-runtime-network, the network they share,
          // the endpoint setting, and the executable mock schema.
          ...(relay
            ? [
                tpl("src/relay/index.ts"),
                tpl("src/relay/createEnvironment.ts"),
                tpl("src/relay/createEnvironment.test.ts"),
                copy("src/relay/createNetwork.ts"),
                copy("src/relay/localExecutor.ts"),
                copy("src/relay/localExecutor.test.ts"),
                copy("src/relay/readGraphqlUrl.ts"),
                copy("src/relay/readGraphqlUrl.test.ts"),
                copy("src/relay/schema.ts"),
                copy("src/relay/schema.test.ts"),
              ]
            : []),
          ...(relay && !spa
            ? [
                copy("src/relay/createServerEnvironment.ts"),
                copy("src/relay/createServerEnvironment.test.ts"),
                copy("src/relay/serverAnswers.ts"),
                copy("src/relay/types.ts"),
              ]
            : []),

          // Domain: catalog (the demo, with --relay): a query, a fragment,
          // and the route whose `warm` fetches the page's data
          ...(demo && relay
            ? [
                tpl("src/domains/catalog/CatalogPage.tsx"),
                tpl("src/domains/catalog/ProductList.tsx"),
                tpl("src/domains/catalog/ProductList.stories.tsx"),
                tpl("src/domains/catalog/ProductList.test.tsx"),
                tpl("src/domains/catalog/ProductCard.tsx"),
                copy("src/domains/catalog/ErrorBoundary.tsx"),
                tpl("src/domains/catalog/ErrorBoundary.test.tsx"),
                copy("src/domains/catalog/routes.ts"),
                copy("src/domains/catalog/routes.test.ts"),
                copy("src/domains/catalog/index.ts"),
              ]
            : []),

          // Standalone dependency patches (with --relay): a standalone app
          // cannot inherit a workspace's patches/, so they ship with the
          // scaffold and are applied via "patchedDependencies" in
          // package.json. Inside a bun workspace the WORKSPACE ROOT owns
          // patching — bun resolves patch paths from the root, so an
          // app-local block would abort `bun install` ("Couldn't find patch
          // file") — hence neither patches/ nor patchedDependencies are
          // emitted there.
          when(
            relay && !standalone,
            info(
              `Scaffolding into the bun workspace at "${workspaceRoot}" — ` +
                "dependency patches are owned by the workspace root, so no " +
                "app-local patches/ or patchedDependencies were emitted. " +
                "Ensure the workspace root patches react-relay and " +
                "relay-runtime (see the app README).",
            ),
          ),
          // react-relay: cjs-module-lexer export hints so named imports survive
          // Node SSR externalisation.
          when(relay && standalone, carry("patches/react-relay@21.0.1.patch")),
          // relay-runtime: real `module.exports.X = undefined;` assignments for
          // type-only names (ConcreteRequest, ReaderFragment, FragmentRefs…)
          // that relay-compiler's TypeScript artifacts import as values —
          // strict ESM-CJS interop (Node ESM, Vite's SSR module runner, Bun)
          // rejects them otherwise. Real assignments, not a dead-branch lexer
          // hint: Bun's interop reflects the actual runtime exports object.
          when(
            relay && standalone,
            carry("patches/relay-runtime@21.0.1.patch"),
          ),

          // Lib: Navigation (a link per page the app has)
          tpl("src/lib/Navigation/Navigation.tsx"),
          copy("src/lib/Navigation/index.ts"),
          tpl("src/lib/Navigation/Navigation.test.tsx"),

          // Lib: TopBar — the application's name and the navigation above
          // every page layout
          tpl("src/lib/TopBar/TopBar.tsx"),
          tpl("src/lib/TopBar/TopBar.test.tsx"),
          tpl("src/lib/TopBar/TopBar.stories.tsx"),
          copy("src/lib/TopBar/types.ts"),
          copy("src/lib/TopBar/styles.css"),
          copy("src/lib/TopBar/index.ts"),

          // Lib: LoadingMessage — the route fallback the shell renders
          tpl("src/lib/LoadingMessage/LoadingMessage.tsx"),
          tpl("src/lib/LoadingMessage/LoadingMessage.test.tsx"),
          copy("src/lib/LoadingMessage/index.ts"),

          // Lib: CodeMessage — a translated paragraph whose backticked names
          // render as code (with --intl, the only answer whose pages use it)
          ...(intl
            ? [
                copy("src/lib/CodeMessage/CodeMessage.tsx"),
                copy("src/lib/CodeMessage/CodeMessage.test.tsx"),
                copy("src/lib/CodeMessage/types.ts"),
                copy("src/lib/CodeMessage/index.ts"),
              ]
            : []),

          // Test helpers: the providers the shell mounts, the route names the
          // app links to, and the browser APIs jsdom lacks
          tpl("src/testing/renderWithProviders.tsx"),
          tpl("src/testing/fixtures.ts"),
          copy("src/testing/browserStubs.ts"),

          // Lib: ThemeSelector
          tpl("src/lib/ThemeSelector/ThemeSelector.tsx"),
          tpl("src/lib/ThemeSelector/ThemeSelector.test.tsx"),
          tpl("src/lib/ThemeSelector/index.ts"),
          when(!spa, copy("src/lib/ThemeSelector/ServerThemeContext.ts")),
          when(!spa, tpl("src/lib/ThemeSelector/ThemeSelector.ssr.test.tsx")),

          // Lib: LocaleSelector, and the locale configuration and one catalog
          // per locale (with --intl)
          ...(intl
            ? [
                tpl("src/lib/LocaleSelector/LocaleSelector.tsx"),
                copy("src/lib/LocaleSelector/LocaleSelector.test.tsx"),
                copy("src/lib/LocaleSelector/index.ts"),
                copy("src/i18n/config.ts"),
                copy("src/i18n/catalogs.ts"),
                tpl("src/i18n/en.ts"),
                tpl("src/i18n/fr.ts"),
                tpl("src/i18n/ar.ts"),
                copy("src/i18n/index.ts"),
                tpl("src/i18n/negotiation.test.ts"),
              ]
            : []),

          // Lib: ExampleComponent
          copy("src/lib/ExampleComponent/ExampleComponent.tsx"),
          copy("src/lib/ExampleComponent/ExampleComponent.stories.tsx"),
          copy("src/lib/ExampleComponent/ExampleComponent.test.tsx"),
          copy("src/lib/ExampleComponent/index.ts"),
          copy("src/lib/ExampleComponent/types.ts"),
          copy("src/lib/ExampleComponent/styles.css"),

          // Lib: LazyComponent
          tpl("src/lib/LazyComponent/LazyComponent.tsx"),
          tpl("src/lib/LazyComponent/LazyComponent.stories.tsx"),
          copy("src/lib/LazyComponent/index.ts"),

          // Lib: ClientOnly (the catalog page's SSR guard: with the demo and
          // --relay, on the server arm only — in a client-only app deferring
          // past the first hydration pass is a guaranteed no-op)
          ...(demo && relay && !spa
            ? [
                copy("src/lib/ClientOnly/ClientOnly.tsx"),
                copy("src/lib/ClientOnly/ClientOnly.test.tsx"),
                copy("src/lib/ClientOnly/index.ts"),
              ]
            : []),

          // Lib barrel: one import alias, `#lib`, for every component above
          tpl("src/lib/index.ts"),

          // Vite types
          copy("src/vite-env.d.ts"),

          // Storybook (the relay mocking addon only with --relay)
          tpl(".storybook/main.ts"),
          tpl(".storybook/preview.ts"),
          copy(".storybook/decorators/withRouter.tsx"),
          when(intl, copy(".storybook/decorators/withI18n.tsx")),
          tpl(".storybook/decorators/index.ts"),

          // Static asset dirs (kept by placeholder; both wired into Storybook staticDirs)
          copy("src/assets/.gitkeep"),
          copy("public/.gitkeep"),
          copy("public/robots.txt"),

          // Install dependencies with the detected package manager, or a no-op
          // when none was found / the user declined. Built above where `pm` is
          // narrowed to non-null, so the install command never invents a manager;
          // the scaffold completes and the closing message says what to run.
          installTask ?? pure(undefined),

          info(finalMessage),
        ]);
      });
    });
  },
};

export default generator;
