import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { produceReference } from "@canonical/summon-core/testing";
import { dryRun, dryRunWith, type Effect } from "@canonical/task";
import { describe, expect, it } from "vitest";
import { generators } from "./index.js";
import { PRAGMA_WEB_VERSION } from "./shared/versions.js";

const produceReact = () =>
  produceReference({
    generator: generators["application/react"],
    answers: {
      appPath: "my-app",
      forms: true,
      appShell: true,
      intl: true,
      rendering: "ssr",
      relay: false,
      runInstall: false,
    },
  });

describe("application/react generator", () => {
  it("produces effects for all expected files", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: false,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: false,
        runInstall: false,
      }),
    );

    // template() produces WriteFile, copyFile() produces CopyFile
    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    // EJS templates (interpolated)
    expect(filePaths).toContain("my-app/package.json");
    expect(filePaths).toContain("my-app/README.md");

    // Static copies
    expect(filePaths).toContain("my-app/tsconfig.json");
    expect(filePaths).toContain("my-app/vite.config.ts");
    expect(filePaths).toContain("my-app/biome.json");
    expect(filePaths).toContain("my-app/index.html");
    expect(filePaths).toContain("my-app/.gitignore");
    expect(filePaths).toContain("my-app/.browserslistrc");
    expect(filePaths).toContain("my-app/src/formatDocumentTitle.ts");
    expect(filePaths).toContain("my-app/src/client/entry.tsx");
    expect(filePaths).toContain("my-app/src/Shell.tsx");
    expect(filePaths).toContain("my-app/src/types.ts");
    expect(filePaths).toContain("my-app/src/client/readInitialData.ts");
    expect(filePaths).toContain("my-app/src/client/entry.test.tsx");
    expect(filePaths).toContain("my-app/src/server/renderPage.tsx");
    expect(filePaths).toContain("my-app/src/server/renderPage.test.tsx");
    expect(filePaths).toContain("my-app/src/server/readOrigin.ts");
    expect(filePaths).toContain("my-app/src/server/server.bun.ts");
    expect(filePaths).toContain("my-app/src/server/preview.bun.ts");
    // One server stack: Bun, unless Express is asked for.
    expect(filePaths).not.toContain("my-app/src/server/server.express.ts");
    expect(filePaths).not.toContain("my-app/src/server/preview.express.ts");
    expect(filePaths).toContain("my-app/public/robots.txt");
    expect(filePaths).toContain("my-app/src/sitemap/renderSitemap.ts");
    expect(filePaths).toContain("my-app/src/sitemap/getSitemapItems.ts");
    expect(filePaths).toContain("my-app/vitest.e2e.config.ts");
    expect(filePaths).toContain("my-app/test/e2e/serverHarness.ts");
    expect(filePaths).toContain("my-app/test/e2e/servers.e2e.ts");
    expect(filePaths).toContain("my-app/src/domains/marketing/HomePage.tsx");
    expect(filePaths).toContain("my-app/src/domains/marketing/routes.ts");
    expect(filePaths).toContain("my-app/src/routes.tsx");
    expect(filePaths).toContain("my-app/src/lib/Navigation/Navigation.tsx");
    expect(filePaths).toContain("my-app/src/lib/Navigation/index.ts");
    expect(filePaths).toContain("my-app/src/lib/index.ts");
    expect(filePaths).toContain("my-app/src/vite-env.d.ts");
    expect(filePaths).toContain("my-app/src/styles/index.css");
    expect(filePaths).toContain("my-app/src/styles/app.css");
    expect(filePaths).toContain("my-app/.storybook/main.ts");
    expect(filePaths).toContain("my-app/.storybook/preview.ts");
    expect(filePaths).toContain("my-app/.storybook/decorators/withRouter.tsx");
    expect(filePaths).toContain("my-app/.storybook/decorators/index.ts");

    // Account domain
    expect(filePaths).toContain("my-app/src/domains/account/AccountPage.tsx");
    expect(filePaths).toContain("my-app/src/domains/account/LoginPage.tsx");
    expect(filePaths).toContain("my-app/src/domains/account/routes.ts");

    // Contact domain NOT included when forms=false
    expect(filePaths).not.toContain(
      "my-app/src/domains/contact/ContactPage.tsx",
    );
    expect(filePaths).not.toContain("my-app/src/domains/contact/routes.ts");
  });

  /**
   * The two stylesheets a generated application owns — the shell's and the
   * example component's — carry its own rules, so they belong in `app`: the
   * layer a consumer's CSS goes in, above every layer `@canonical/styles`
   * names. Left unlayered they would outrank every design-system rule they
   * touched, because unlayered CSS beats any layer.
   *
   * Nothing else checks a plain `.css` template. `renderedOutput.test.ts`
   * covers `.ejs` files only, and the assertions above check that these two
   * are emitted, not what is in them. The other half of the guarantee — that
   * the entry imports `#styles/index.css`, and with it the order statement,
   * before anything that pulls these files in — is asserted by the change that
   * fixes that import order (canonical/pragma-web#1122).
   */
  it("pins the pragma-web packages to the release the templates are written against", async () => {
    const tree = await produceReact();
    const { dependencies } = JSON.parse(
      tree.get("my-app/package.json") ?? "{}",
    ) as { dependencies: Record<string, string> };

    for (const name of [
      "@canonical/react-ds-app",
      "@canonical/react-ds-global-form",
      "@canonical/router-react",
      "@canonical/i18n-react",
    ]) {
      expect(dependencies[name], name).toBe(`^${PRAGMA_WEB_VERSION}`);
    }
  });

  it("checks the selects' input chrome on their wrapping element", async () => {
    const tree = await produceReact();
    const test = tree.get("my-app/src/lib/TopBar/TopBar.test.tsx") ?? "";

    // The `<select>` sits inside a `ds input select` wrapper, which carries
    // the chrome.
    expect(test.match(/\.parentElement,/g)).toHaveLength(2);
    expect(test).not.toMatch(
      /name: "(Color theme|Language)" \}\)\)\.toHaveClass/,
    );
  });

  it("emits the application's own CSS in @layer app", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: false,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: false,
        runInstall: false,
      }),
    );

    const contents = new Map(
      result.effects
        .filter((e) => e._tag === "WriteFile")
        .map((e) => [
          (e as { path: string }).path,
          (e as { content: string }).content,
        ]),
    );

    for (const emitted of [
      "my-app/src/styles/app.css",
      "my-app/src/lib/ExampleComponent/styles.css",
    ]) {
      const source = contents.get(emitted);
      expect(source, emitted).toBeDefined();

      // Exactly one layer, and it is the consumer's.
      expect(source?.match(/@layer[^;{]*[;{]/g)).toEqual(["@layer app {"]);

      // Both ends: anything outside the block is unlayered, and a rule
      // appended below the wrapper is the easy one to miss — the file still
      // opens with the block and still holds exactly one `@layer`.
      const code = (source ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
      const open = code.indexOf("@layer app {");
      expect(code.slice(0, open).trim()).toBe("");

      // Walk to the brace that closes the wrapper rather than taking the last
      // one in the file, which a rule appended below it would supply.
      let depth = 0;
      let close = -1;
      for (let i = open; i < code.length; i += 1) {
        if (code[i] === "{") depth += 1;
        else if (code[i] === "}" && --depth === 0) {
          close = i;
          break;
        }
      }
      expect(close).toBeGreaterThan(-1);
      expect(code.slice(close + 1).trim()).toBe("");
    }
  });

  it("scaffolds every file present in the templates directory", () => {
    // Authoritative manifest-completeness guard: enumerate the templates dir on
    // disk and assert each file is emitted by the generator. The manifest is a
    // hand-maintained allow-list, so a new template file added without a matching
    // copy()/template() entry would silently never reach generated apps — this
    // test fails loudly when that happens.
    const templatesDir = fileURLToPath(
      new URL("./application/react/templates", import.meta.url),
    );
    const onDisk = readdirSync(templatesDir, { recursive: true })
      .map((entry) => String(entry).split(path.sep).join("/"))
      .filter((rel) => statSync(path.join(templatesDir, rel)).isFile())
      // `.ejs` templates are emitted at the interpolated dest (suffix stripped).
      .map((rel) => (rel.endsWith(".ejs") ? rel.slice(0, -".ejs".length) : rel))
      // The dotless `gitignore` template is emitted as `.gitignore` (npm strips
      // a literal `.gitignore` from tarballs, so it ships dotless — see the
      // generator). Map it back to its emitted dest for this check.
      .map((rel) => (rel === "gitignore" ? ".gitignore" : rel));

    // Generate with all features on so conditionally-included templates emit.
    // `rendering` is "ssr" because it is SUBTRACTIVE (the SPA tree is a strict
    // subset of the SSR one), and each server stack is a run of its own, since
    // one application carries only one.
    const emittedBy = (server: "bun" | "express") =>
      dryRun(
        generators["application/react"].generate({
          appPath: "my-app",
          forms: true,
          appShell: true,
          intl: true,
          rendering: "ssr",
          server,
          relay: true,
          demo: true,
          runInstall: false,
        }),
      ).effects.flatMap((e) =>
        e._tag === "WriteFile" || e._tag === "CopyFile"
          ? [
              (e as { path?: string; dest?: string }).path ??
                (e as { dest?: string }).dest,
            ]
          : [],
      );
    const emitted = new Set([...emittedBy("bun"), ...emittedBy("express")]);

    const missing = onDisk.filter((rel) => !emitted.has(`my-app/${rel}`));
    expect(
      missing,
      `templates not wired into the manifest: ${missing}`,
    ).toEqual([]);
  });

  it("names generated unit tests *.test.ts(x), the pattern its Vitest config includes", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: true,
        appShell: true,
        intl: true,
        rendering: "ssr",
        relay: true,
        runInstall: false,
      }),
    );
    const testFiles = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest ??
          "",
      )
      .filter((p) => /\.tests?\.tsx?$/.test(p));

    expect(testFiles).toContain(
      "my-app/src/lib/ExampleComponent/ExampleComponent.test.tsx",
    );
    expect(testFiles.filter((p) => p.includes(".tests."))).toEqual([]);

    const vitestConfig = readFileSync(
      fileURLToPath(
        new URL(
          "./application/react/templates/vitest.config.ts",
          import.meta.url,
        ),
      ),
      "utf8",
    );
    expect(vitestConfig).toContain(
      'include: ["src/**/*.test.ts", "src/**/*.test.tsx"]',
    );
  });

  it("includes contact domain when forms=true", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: true,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: false,
        runInstall: false,
      }),
    );

    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    expect(filePaths).toContain("my-app/src/domains/contact/ContactPage.tsx");
    expect(filePaths).toContain("my-app/src/domains/contact/routes.ts");

    // routes.tsx is generated as an EJS template (WriteFile effect exists)
    // Note: readFile is mocked in dry-run so we can't inspect rendered content,
    // but we verify the template is wired up and the contact files are generated.
    const routesEffect = result.effects.find(
      (e) =>
        e._tag === "WriteFile" &&
        (e as { path: string }).path === "my-app/src/routes.tsx",
    );
    expect(routesEffect).toBeDefined();
  });

  it("excludes contact domain files when forms=false", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: false,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: false,
        runInstall: false,
      }),
    );

    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    expect(filePaths).not.toContain(
      "my-app/src/domains/contact/ContactPage.tsx",
    );
    expect(filePaths).not.toContain("my-app/src/domains/contact/routes.ts");
  });

  it("includes the application shell and the dashboard when appShell=true", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: true,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: false,
        runInstall: false,
      }),
    );

    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    expect(filePaths).toContain(
      "my-app/src/lib/ApplicationShell/ApplicationShell.tsx",
    );
    expect(filePaths).toContain("my-app/src/lib/RouterLink/RouterLink.tsx");
    expect(filePaths).toContain(
      "my-app/src/lib/CanonicalLogo/CanonicalLogo.tsx",
    );
    expect(filePaths).toContain("my-app/src/domains/dashboard/routes.ts");
    expect(filePaths).toContain(
      "my-app/src/domains/dashboard/DashboardLayout.tsx",
    );
    expect(filePaths).toContain(
      "my-app/src/domains/dashboard/OverviewPage.tsx",
    );
    expect(filePaths).toContain(
      "my-app/src/domains/dashboard/InstancesPage.tsx",
    );
    expect(filePaths).toContain(
      "my-app/src/domains/dashboard/SettingsPage.tsx",
    );
    expect(filePaths).toContain(
      "my-app/src/domains/dashboard/hooks/useDashboardNavigation.ts",
    );
  });

  it("excludes the application shell and the dashboard when appShell=false", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: true,
        appShell: false,
        intl: false,
        rendering: "ssr",
        relay: false,
        runInstall: false,
      }),
    );

    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    expect(filePaths.some((p) => p?.includes("/ApplicationShell/"))).toBe(
      false,
    );
    expect(filePaths.some((p) => p?.includes("/RouterLink/"))).toBe(false);
    expect(filePaths.some((p) => p?.includes("/CanonicalLogo/"))).toBe(false);
    expect(filePaths.some((p) => p?.includes("/domains/dashboard/"))).toBe(
      false,
    );
    // The top bar stays: it is every page's frame, with or without the shell.
    expect(filePaths).toContain("my-app/src/lib/TopBar/TopBar.tsx");
  });

  it("includes the relay layer, catalog domain, and patches when relay=true", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: false,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: true,
        runInstall: false,
      }),
    );

    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    // Relay layer: compiler config, the schema at the project root, the
    // environments on relay-runtime-network, and the executable mock schema.
    // The compiler's artifacts are not scaffolded: the scripts compile them.
    expect(filePaths).toContain("my-app/relay.config.json");
    expect(filePaths).toContain("my-app/schema.graphql");
    expect(filePaths).toContain("my-app/src/relay/schema.ts");
    expect(filePaths).toContain("my-app/src/relay/schema.test.ts");
    expect(filePaths).toContain("my-app/src/relay/createEnvironment.ts");
    expect(filePaths).toContain("my-app/src/relay/createServerEnvironment.ts");
    expect(filePaths).toContain("my-app/src/relay/createNetwork.ts");
    expect(filePaths).toContain("my-app/src/relay/index.ts");
    expect(filePaths.filter((p) => p?.includes("__generated__"))).toEqual([]);

    // Catalog example domain
    expect(filePaths).toContain("my-app/src/domains/catalog/CatalogPage.tsx");
    expect(filePaths).toContain("my-app/src/domains/catalog/ProductList.tsx");
    expect(filePaths).toContain(
      "my-app/src/domains/catalog/ProductList.stories.tsx",
    );
    expect(filePaths).toContain(
      "my-app/src/domains/catalog/ProductList.test.tsx",
    );
    expect(filePaths).toContain("my-app/src/domains/catalog/ProductCard.tsx");
    expect(filePaths).toContain("my-app/src/domains/catalog/ErrorBoundary.tsx");
    expect(filePaths).toContain(
      "my-app/src/domains/catalog/ErrorBoundary.test.tsx",
    );
    expect(filePaths).toContain("my-app/src/domains/catalog/routes.ts");
    expect(filePaths).toContain("my-app/src/domains/catalog/routes.test.ts");

    // ClientOnly SSR guard (relay is its only consumer today)
    expect(filePaths).toContain("my-app/src/lib/ClientOnly/ClientOnly.tsx");
    expect(filePaths).toContain(
      "my-app/src/lib/ClientOnly/ClientOnly.test.tsx",
    );
    expect(filePaths).toContain("my-app/src/lib/ClientOnly/index.ts");

    // Standalone dependency patches applied via patchedDependencies. The
    // relative "my-app" resolves under this package's directory, which no
    // workspace glob of the pragma root covers — so the dry-run takes the
    // standalone path and the patches are emitted.
    expect(filePaths).toContain("my-app/patches/react-relay@21.0.1.patch");
    expect(filePaths).toContain("my-app/patches/relay-runtime@21.0.1.patch");
    // The network library's release needs no patch.
    expect(
      filePaths.filter((p) => p?.includes("relay-runtime-network")),
    ).toEqual([]);
  });

  it("omits patches when the app path is inside a bun workspace", () => {
    // Real-filesystem fixture: workspace detection walks the actual disk, so
    // build a throwaway workspace root whose globs cover the app path. Only
    // ancestors are probed — the app directory itself never needs to exist.
    const workspaceRoot = mkdtempSync(path.join(tmpdir(), "summon-app-ws-"));
    try {
      writeFileSync(
        path.join(workspaceRoot, "package.json"),
        JSON.stringify({ name: "ws-root", workspaces: ["apps/*"] }),
      );
      mkdirSync(path.join(workspaceRoot, "apps"), { recursive: true });
      const appPath = path.join(workspaceRoot, "apps", "my-app");

      const result = dryRun(
        generators["application/react"].generate({
          appPath,
          forms: false,
          appShell: true,
          intl: false,
          rendering: "ssr",
          relay: true,
          runInstall: false,
        }),
      );

      const filePaths = result.effects
        .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
        .map(
          (e) =>
            (e as { path?: string; dest?: string }).path ??
            (e as { dest?: string }).dest,
        );

      // The relay layer itself is still scaffolded…
      expect(filePaths).toContain(path.join(appPath, "relay.config.json"));
      expect(filePaths).toContain(
        path.join(appPath, "src/relay/createEnvironment.ts"),
      );
      // …but the workspace root owns patching: no patches/ directory at all.
      expect(filePaths.filter((p) => p?.includes("/patches/"))).toEqual([]);
    } finally {
      rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("excludes the relay layer, catalog domain, and patches when relay=false", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: true,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: false,
        runInstall: false,
      }),
    );

    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    // No src/relay/, no catalog domain, no ClientOnly, no patches.
    expect(filePaths.filter((p) => p?.startsWith("my-app/src/relay/"))).toEqual(
      [],
    );
    expect(
      filePaths.filter((p) => p?.startsWith("my-app/src/domains/catalog/")),
    ).toEqual([]);
    expect(
      filePaths.filter((p) => p?.startsWith("my-app/src/lib/ClientOnly/")),
    ).toEqual([]);
    expect(filePaths.filter((p) => p?.startsWith("my-app/patches/"))).toEqual(
      [],
    );
    expect(filePaths).not.toContain("my-app/relay.config.json");
    expect(filePaths).not.toContain("my-app/schema.graphql");
  });

  it('includes the server, sitemap and ClientOnly when rendering="ssr"', () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: true,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: true,
        runInstall: false,
      }),
    );
    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    expect(filePaths).toContain("my-app/src/server/renderPage.tsx");
    expect(filePaths).toContain("my-app/src/server/server.bun.ts");
    expect(filePaths).toContain("my-app/src/server/preview.bun.ts");
    expect(filePaths).toContain("my-app/src/sitemap/renderSitemap.ts");
    expect(filePaths).toContain("my-app/src/sitemap/getSitemapItems.ts");
    // The theme and language forms post to the server without JavaScript.
    expect(filePaths).toContain("my-app/src/server/handlePreferenceForm.ts");
    expect(filePaths).toContain(
      "my-app/src/server/handlePreferenceForm.test.ts",
    );
    expect(filePaths).toContain("my-app/src/server/resolveReturnTo.ts");
    expect(filePaths).toContain(
      "my-app/src/lib/ThemeSelector/ServerThemeContext.ts",
    );
    expect(filePaths).toContain(
      "my-app/src/lib/ThemeSelector/ThemeSelector.ssr.test.tsx",
    );
    // ClientOnly is an SSR-safety wrapper, so it rides --relay AND the SSR arm.
    expect(filePaths).toContain("my-app/src/lib/ClientOnly/ClientOnly.tsx");
  });

  it('excludes the server, sitemap and ClientOnly when rendering="spa"', () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: true,
        appShell: true,
        intl: false,
        rendering: "spa",
        relay: true,
        runInstall: false,
      }),
    );
    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    expect(
      filePaths.filter((p) => p?.startsWith("my-app/src/server/")),
    ).toEqual([]);
    expect(
      filePaths.filter((p) => p?.startsWith("my-app/src/sitemap/")),
    ).toEqual([]);
    expect(
      filePaths.filter((p) => p?.startsWith("my-app/src/lib/ClientOnly/")),
    ).toEqual([]);
    // With no server, nothing reads the theme on the server.
    expect(filePaths).not.toContain(
      "my-app/src/lib/ThemeSelector/ServerThemeContext.ts",
    );
    expect(filePaths).toContain(
      "my-app/src/lib/ThemeSelector/ThemeSelector.test.tsx",
    );
    // The e2e harness is not SSR machinery — it spawns `bun run <script>` and
    // polls HTTP, which the surviving dev/preview cells still need.
    expect(filePaths).toContain("my-app/test/e2e/serverHarness.ts");
    expect(filePaths).toContain("my-app/test/e2e/servers.e2e.ts");
    expect(filePaths).toContain("my-app/vitest.e2e.config.ts");
    // The SPA arm is subtractive: the relay layer it does not touch ships.
    expect(filePaths).toContain("my-app/src/relay/createEnvironment.ts");
    // …but none of the server's: no records to capture, no initial data.
    expect(filePaths).not.toContain(
      "my-app/src/relay/createServerEnvironment.ts",
    );
    expect(filePaths).not.toContain("my-app/src/types.ts");
    expect(filePaths).not.toContain("my-app/src/client/readInitialData.ts");
    expect(filePaths).not.toContain("my-app/src/client/entry.test.tsx");
    expect(filePaths).toContain("my-app/patches/react-relay@21.0.1.patch");
  });

  it("includes the i18n layer and locale switcher when intl=true", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: false,
        appShell: true,
        intl: true,
        rendering: "ssr",
        relay: false,
        runInstall: false,
      }),
    );
    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    expect(filePaths).toContain("my-app/src/i18n/config.ts");
    expect(filePaths).toContain("my-app/src/i18n/en.ts");
    expect(filePaths).toContain("my-app/src/i18n/fr.ts");
    expect(filePaths).toContain("my-app/src/i18n/ar.ts");
    expect(filePaths).toContain(
      "my-app/src/lib/LocaleSelector/LocaleSelector.tsx",
    );
    expect(filePaths).toContain("my-app/.storybook/decorators/withI18n.tsx");
  });

  it("excludes the i18n layer and locale switcher when intl=false", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: false,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: false,
        runInstall: false,
      }),
    );
    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    expect(filePaths.filter((f) => String(f).includes("/i18n/"))).toEqual([]);
    expect(
      filePaths.filter((f) => String(f).includes("LocaleSelector")),
    ).toEqual([]);
    expect(filePaths.filter((f) => String(f).includes("withI18n"))).toEqual([]);
  });

  it("uses the appPath in file paths", () => {
    const result = dryRun(
      generators["application/react"].generate({
        appPath: "custom-app",
        forms: false,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: false,
        runInstall: false,
      }),
    );

    const filePaths = result.effects
      .filter((e) => e._tag === "WriteFile" || e._tag === "CopyFile")
      .map(
        (e) =>
          (e as { path?: string; dest?: string }).path ??
          (e as { dest?: string }).dest,
      );

    expect(filePaths).toContain("custom-app/package.json");
    expect(filePaths).toContain("custom-app/src/client/entry.tsx");
  });

  it("refuses to scaffold over an existing directory", () => {
    // Every write's default undo is a delete, so overwrite-then-`--undo`
    // would destroy pre-existing files — the guard must hard-fail, not warn.
    const task = generators["application/react"].generate({
      appPath: "my-app",
      forms: false,
      appShell: true,
      intl: false,
      rendering: "ssr",
      relay: false,
      runInstall: false,
    });
    const mocks = new Map<string, (effect: Effect) => unknown>([
      ["Exists", (e) => (e as { path: string }).path === "my-app"],
    ]);

    expect(() => dryRunWith(task, mocks)).toThrow(/already exists/);
  });

  /** The paths a dry run of the React generator writes. */
  const pathsFor = (
    answers: Partial<
      Parameters<(typeof generators)["application/react"]["generate"]>[0]
    >,
  ) =>
    dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: true,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: true,
        runInstall: false,
        ...answers,
      }),
    ).effects.flatMap((e) =>
      e._tag === "WriteFile" ? [(e as { path: string }).path] : [],
    );

  it('scaffolds the Express stack, and only it, with server="express"', () => {
    const filePaths = pathsFor({ server: "express" });

    expect(filePaths).toContain("my-app/src/server/server.express.ts");
    expect(filePaths).toContain("my-app/src/server/preview.express.ts");
    expect(filePaths).not.toContain("my-app/src/server/server.bun.ts");
    expect(filePaths).not.toContain("my-app/src/server/preview.bun.ts");
    // The steps every stack runs are the same files.
    expect(filePaths).toContain("my-app/src/server/renderPage.tsx");
    expect(filePaths).toContain("my-app/src/server/handlePreferenceForm.ts");
  });

  it("asks for the server stack only when rendering on the server", () => {
    const server = generators["application/react"].prompts.find(
      (prompt) => prompt.name === "server",
    );

    expect(server?.default).toBe("bun");
    expect(server?.when?.({ rendering: "ssr" })).toBe(true);
    expect(server?.when?.({ rendering: "spa" })).toBe(false);
  });

  it("leaves out the demo pages and their page guard with demo=false", () => {
    const filePaths = pathsFor({ demo: false });

    for (const domain of ["account", "catalog", "contact", "dashboard"]) {
      expect(
        filePaths.filter((p) => p.includes(`/src/domains/${domain}/`)),
        domain,
      ).toEqual([]);
    }
    expect(filePaths).not.toContain(
      "my-app/src/domains/marketing/GuidePage.tsx",
    );
    expect(filePaths).not.toContain("my-app/src/lib/ClientOnly/ClientOnly.tsx");
    // The home page stays, and so does what the other answers chose: the
    // Relay layer, the app shell's components, the form stylesheet.
    expect(filePaths).toContain("my-app/src/domains/marketing/HomePage.tsx");
    expect(filePaths).toContain("my-app/src/relay/createEnvironment.ts");
    expect(filePaths).toContain(
      "my-app/src/lib/ApplicationShell/ApplicationShell.tsx",
    );
  });

  /** The messages a dry run of the React generator logs at `level`. */
  const logsFor = (
    level: string,
    answers: Partial<
      Parameters<(typeof generators)["application/react"]["generate"]>[0]
    >,
  ) =>
    dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: true,
        appShell: true,
        intl: false,
        rendering: "ssr",
        relay: false,
        runInstall: false,
        ...answers,
      }),
    ).effects.flatMap((e) =>
      e._tag === "Log" && (e as { level: string }).level === level
        ? [(e as { message: string }).message]
        : [],
    );

  it("refuses an unknown server stack, whatever the rendering", () => {
    for (const rendering of ["ssr", "spa"] as const) {
      expect(() =>
        dryRun(
          generators["application/react"].generate({
            appPath: "my-app",
            forms: true,
            appShell: true,
            intl: false,
            rendering,
            server: "deno" as never,
            relay: false,
            runInstall: false,
          }),
        ),
      ).toThrow(/Unknown server stack "deno"/);
    }
  });

  it("warns that a server stack is ignored without a server", () => {
    expect(
      logsFor("warn", { rendering: "spa", server: "express" }).join("\n"),
    ).toMatch(/--server express is ignored with --rendering spa/);
    expect(logsFor("warn", { rendering: "ssr", server: "express" })).toEqual(
      expect.not.arrayContaining([expect.stringMatching(/is ignored/)]),
    );
  });

  it("names the page guard in the client-only notice only with the demo", () => {
    const notice = (demo: boolean) =>
      logsFor("info", { rendering: "spa", demo }).find((message) =>
        message.startsWith("Client-only SPA"),
      );

    expect(notice(true)).toContain("page guard");
    expect(notice(false)).not.toContain("page guard");
  });

  it("frames the home page with the application shell without the demo", () => {
    const filePaths = pathsFor({ demo: false, appShell: true });

    expect(filePaths).toContain(
      "my-app/src/lib/ApplicationShell/ApplicationShell.tsx",
    );
    expect(
      filePaths.filter((p) => p.includes("/src/domains/dashboard/")),
    ).toEqual([]);
  });

  it("keeps the demo for a caller that does not answer demo", () => {
    expect(pathsFor({})).toContain("my-app/src/domains/account/routes.ts");
  });

  it("leaves every file but the dependency patches open to the stamp", () => {
    // `applyStamp` gives each file the first line its type takes; a carried
    // (verbatim) write skips it, which only a patch must.
    const carried = dryRun(
      generators["application/react"].generate({
        appPath: "my-app",
        forms: true,
        appShell: true,
        intl: true,
        rendering: "ssr",
        relay: true,
        runInstall: false,
      }),
    ).effects.flatMap((e) =>
      e._tag === "WriteFile" && (e as { verbatim?: boolean }).verbatim
        ? [(e as { path: string }).path]
        : [],
    );

    expect(carried).toEqual([
      "my-app/patches/react-relay@21.0.1.patch",
      "my-app/patches/relay-runtime@21.0.1.patch",
    ]);
  });
});

/** Path → content of every file a generator writes, from a dry run. */
function writtenFiles(
  task: Parameters<typeof dryRun>[0],
): Record<string, string> {
  return Object.fromEntries(
    dryRun(task)
      .effects.filter((e) => e._tag === "WriteFile")
      .map((e) => [
        (e as { path: string }).path,
        (e as { content: string }).content,
      ]),
  );
}

describe("domain generator", () => {
  it("renders its files from templates, byte for byte as before", () => {
    expect(
      writtenFiles(generators.domain.generate({ domainName: "user-settings" })),
    ).toEqual({
      "src/domains/user-settings/MainPage.tsx": `import { Head } from "@canonical/react-head";
import type { ReactElement } from "react";

export default function MainPage(): ReactElement {
  return (
    <section aria-labelledby="main-title">
      <Head title="User Settings" />
      <h1 id="main-title">User Settings</h1>
      <p>This is the main page for the user-settings domain.</p>
    </section>
  );
}
`,
      "src/domains/user-settings/routes.ts": `import { route } from "@canonical/router-core";
import MainPage from "./MainPage.js";

const routes = {
  userSettings: route({
    url: "/user-settings",
    content: MainPage,
  }),
} as const;

export default routes;
`,
    });
  });

  it("creates MainPage.tsx and routes.ts in src/domains/{name}/", () => {
    const result = dryRun(
      generators.domain.generate({ domainName: "billing" }),
    );

    const writeEffects = result.effects.filter((e) => e._tag === "WriteFile");
    const paths = writeEffects.map((e) => (e as { path: string }).path);

    expect(paths).toContain("src/domains/billing/MainPage.tsx");
    expect(paths).toContain("src/domains/billing/routes.ts");
  });

  it("includes correct content in the main page component", () => {
    const result = dryRun(
      generators.domain.generate({ domainName: "billing" }),
    );

    const page = result.effects.find(
      (e) =>
        e._tag === "WriteFile" &&
        (e as { path: string }).path === "src/domains/billing/MainPage.tsx",
    ) as { content: string } | undefined;

    expect(page).toBeDefined();
    expect(page?.content).toContain("export default function MainPage()");
    expect(page?.content).toContain('<Head title="Billing" />');
  });

  it("creates a MakeDir effect for the domain directory", () => {
    const result = dryRun(
      generators.domain.generate({ domainName: "billing" }),
    );

    const mkdirEffects = result.effects.filter((e) => e._tag === "MakeDir");
    const paths = mkdirEffects.map((e) => (e as { path: string }).path);

    expect(paths).toContain("src/domains/billing");
  });
});

describe("wrapper generator", () => {
  it("renders its files from templates, byte for byte as before", () => {
    expect(
      writtenFiles(generators.wrapper.generate({ wrapperName: "side-nav" })),
    ).toEqual({
      "src/lib/SideNavLayout/SideNavLayout.tsx": `import type { ReactNode, ReactElement } from "react";

export default function SideNavLayout({
  children,
}: { children: ReactNode }): ReactElement {
  return <div className="side-nav-layout">{children}</div>;
}
`,
      "src/lib/SideNavLayout/index.ts": `export { default } from "./SideNavLayout.js";
`,
    });
  });

  it("creates {Name}Layout.tsx and index.ts in src/lib/{Name}Layout/", () => {
    const result = dryRun(
      generators.wrapper.generate({ wrapperName: "settings" }),
    );

    const writeEffects = result.effects.filter((e) => e._tag === "WriteFile");
    const paths = writeEffects.map((e) => (e as { path: string }).path);

    expect(paths).toContain("src/lib/SettingsLayout/SettingsLayout.tsx");
    expect(paths).toContain("src/lib/SettingsLayout/index.ts");
  });

  it("generates correct layout content", () => {
    const result = dryRun(
      generators.wrapper.generate({ wrapperName: "settings" }),
    );

    const writeEffects = result.effects.filter((e) => e._tag === "WriteFile");
    const layout = writeEffects.find(
      (e) =>
        (e as { path: string }).path ===
        "src/lib/SettingsLayout/SettingsLayout.tsx",
    ) as { content: string } | undefined;

    expect(layout).toBeDefined();
    expect(layout?.content).toContain(
      "export default function SettingsLayout(",
    );
    expect(layout?.content).toContain('className="settings-layout"');
  });

  it("generates correct barrel export", () => {
    const result = dryRun(
      generators.wrapper.generate({ wrapperName: "settings" }),
    );

    const writeEffects = result.effects.filter((e) => e._tag === "WriteFile");
    const barrel = writeEffects.find(
      (e) => (e as { path: string }).path === "src/lib/SettingsLayout/index.ts",
    ) as { content: string } | undefined;

    expect(barrel).toBeDefined();
    expect(barrel?.content).toContain(
      'export { default } from "./SettingsLayout.js"',
    );
  });
});
