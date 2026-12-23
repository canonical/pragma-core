/**
 * Well-formedness of the RENDERED output, across every flag combination.
 *
 * The conformance fixtures prove the producers agree with each other; they say
 * nothing about whether what they agree on is valid. A syntax error inside an
 * EJS branch renders identically through every producer, so it survives a
 * byte-equality check untouched — and only the combinations someone happens to
 * scaffold by hand would ever catch it.
 *
 * This closes that gap for the class it can close hermetically: every emitted
 * TypeScript file must PARSE and come out of the formatter unchanged, and
 * every emitted JSON file must be JSON. It needs no dependency resolution, so
 * it runs anywhere the package's own tests run, and it covers every
 * combination of the answers the templates branch on rather than the few the
 * fixtures pin.
 *
 * What it deliberately does NOT cover is type errors and build failures: those
 * need the generated app's dependencies installed from the registry, which CI
 * does not reach.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { renderString, withHelpers } from "@canonical/summon-core";
import { describe, expect, it } from "vitest";
import { formatWithBiome } from "../../testing/formatWithBiome.js";
import scaffoldedDomains from "./scaffoldedDomains.js";
import { textHelpers } from "./textHelpers.js";

const templatesDir = fileURLToPath(new URL("./templates", import.meta.url));

/** Every `.ejs` under the templates dir, as paths relative to it. */
const templates = readdirSync(templatesDir, { recursive: true })
  .map((entry) => String(entry).split(path.sep).join("/"))
  .filter((rel) => statSync(path.join(templatesDir, rel)).isFile())
  .filter((rel) => rel.endsWith(".ejs"))
  .sort();

/** One combination of the answers the templates branch on. */
interface Combo {
  readonly forms: boolean;
  readonly appShell: boolean;
  readonly intl: boolean;
  readonly relay: boolean;
  readonly spa: boolean;
  readonly demo: boolean;
  readonly server: "bun" | "express";
}

/**
 * Whether a combination renders as a standalone app (with its own patches)
 * or as one inside a bun workspace. It gates only the patches block in
 * package.json and one README paragraph, so it alternates across the
 * combinations and each side renders under every flag.
 */
const standaloneFor = (combo: Combo) =>
  (combo.forms !== combo.appShell) !== (combo.intl !== combo.relay);

/** The generator's own variable set, minus the parts that do not affect syntax. */
function varsFor(combo: Combo) {
  return withHelpers({
    name: "my-app",
    ...combo,
    domains: scaffoldedDomains(combo),
    standalone: standaloneFor(combo),
    pragmaVersion: "^0.0.0-test",
    pragmaWebVersion: "^0.0.0-web-test",
    ...textHelpers(combo.intl),
  });
}

const BOTH = [false, true];

/**
 * Every combination of the six booleans the templates branch on, and of the
 * server stack where there is a server: 96 in all.
 */
const combos: readonly Combo[] = BOTH.flatMap((forms) =>
  BOTH.flatMap((appShell) =>
    BOTH.flatMap((intl) =>
      BOTH.flatMap((relay) =>
        BOTH.flatMap((demo) =>
          BOTH.flatMap((spa) =>
            (spa ? (["bun"] as const) : (["bun", "express"] as const)).map(
              (server) => ({ forms, appShell, intl, relay, demo, spa, server }),
            ),
          ),
        ),
      ),
    ),
  ),
);

const label = (c: Combo) =>
  `${c.spa ? "spa" : `ssr on ${c.server}`}${c.forms ? " +forms" : ""}${c.appShell ? " +app-shell" : ""}${c.intl ? " +intl" : ""}${c.relay ? " +relay" : ""}${c.demo ? " +demo" : ""}`;

describe("rendered template output is well-formed in every combination", () => {
  for (const combo of combos) {
    it(`${label(combo)}: every emitted file renders, parses, and is valid`, () => {
      const vars = varsFor(combo);
      const typescript: Record<string, string> = {};

      for (const rel of templates) {
        const source = readFileSync(path.join(templatesDir, rel), "utf8");

        // 1. The template renders at all. An unbalanced tag or an undefined
        //    variable in a branch only this combination reaches throws here.
        let rendered: string;
        try {
          rendered = renderString(source, vars);
        } catch (error) {
          throw new Error(
            `${rel} failed to render for ${label(combo)}: ${(error as Error).message}`,
          );
        }

        const dest = rel.slice(0, -".ejs".length);

        // 2. Emitted TypeScript is collected here and parsed below, the whole
        //    combination in one Biome process.
        if (dest.endsWith(".ts") || dest.endsWith(".tsx")) {
          typescript[dest] = rendered;
        }

        // 3. Emitted JSON is JSON. The templates hand-manage commas around
        //    their gates, which is precisely where a subtractive answer breaks.
        if (dest.endsWith(".json")) {
          expect(
            () => JSON.parse(rendered),
            `${dest} is not valid JSON for ${label(combo)}`,
          ).not.toThrow();
        }
      }

      expect(Object.keys(typescript).length).toBeGreaterThan(0);
      const { failures, formatted } = formatWithBiome(typescript);
      expect(
        failures,
        `emitted TypeScript does not parse for ${label(combo)}`,
      ).toBeNull();
      // 4. Emitted TypeScript is already formatted, so a scaffolded app
      //    passes its own `biome check` before anyone edits it.
      for (const [file, source] of Object.entries(typescript)) {
        expect(
          formatted[file],
          `${file} is not formatted for ${label(combo)}`,
        ).toBe(source);
      }
    });
  }
});

/**
 * The root declaration and the import order, asserted on the rendered text.
 *
 * These facts are what makes a scaffolded application render as the design
 * system expects, and every one of them is a line in a template that a later
 * edit can quietly move: the class list on `<html>`, and the position of the
 * stylesheet among the entry's imports. The first decides which density
 * channel every control reads; the second decides whether the layer statement
 * is the first thing in the built stylesheet or the 75th kilobyte of it.
 * Neither shows up as a syntax error, so neither is covered by the parse gate
 * above.
 *
 * The root carries context and density, and the theme where the server
 * resolves one. Nothing on it declares the design system itself: its
 * stylesheet applies to the page as it stands.
 */
describe("the rendered application declares its context and density", () => {
  /** The class list every rendered `<html>` must carry. */
  const ROOT_CLASSES = "app comfortable";

  const render = (rel: string, combo: (typeof combos)[number]) =>
    renderString(
      readFileSync(path.join(templatesDir, rel), "utf8"),
      varsFor(combo),
    );

  for (const combo of combos) {
    it(`${label(combo)}: <html> carries \`${ROOT_CLASSES}\` and no \`ds\``, () => {
      const html = render("index.html.ejs", combo);
      expect(html).toContain(`<html lang="en" class="${ROOT_CLASSES}">`);

      // The SPA arm has no server entry to render.
      if (combo.spa) return;

      // The opening tag on its own line, which is the shape the formatter
      // gives it — a bare `/<html/` would also match the prose in the comment
      // above it. Each rendered root carries the classes, with the theme
      // appended at runtime.
      const server = render("src/server/renderPage.tsx.ejs", combo);
      const roots = [...server.matchAll(/^\s*<html$/gm)];
      expect(roots.length).toBeGreaterThan(0);
      expect(
        [...server.matchAll(/className=\{\["([^"]*)"/g)].map(
          ([, list]) => list,
        ),
      ).toEqual(roots.map(() => ROOT_CLASSES));
    });

    it(`${label(combo)}: the stylesheet is the first import`, () => {
      // "First import" is what the cascade needs: the design system's layer
      // statement has to reach the page before any component's rules do.
      const firstImport = (source: string) => source.match(/^import .*$/m)?.[0];

      expect(firstImport(render("src/client/entry.tsx.ejs", combo))).toBe(
        'import "../styles/index.css";',
      );
      expect(firstImport(render(".storybook/preview.ts.ejs", combo))).toBe(
        'import "../src/styles/index.css";',
      );
      if (!combo.spa) {
        expect(
          firstImport(render("src/server/renderPage.tsx.ejs", combo)),
        ).toBe('import "../styles/app.css";');
      }
    });

    it(`${label(combo)}: the stylesheet imports the fonts and the components`, () => {
      const styles = render("src/styles/index.css.ejs", combo);
      const imports = [...styles.matchAll(/^@import url\("(.+?)"\);$/gm)].map(
        ([, specifier]) => specifier,
      );

      // Order is the point: the fonts (unlayered `@font-face`), then the layer
      // statement, then every component sheet, then the application's own.
      expect(imports.slice(0, 3)).toEqual([
        "@canonical/styles/fonts",
        "@canonical/styles",
        "@canonical/react-ds-global/index.css",
      ]);
      expect(imports.at(-1)).toBe("./app.css");
    });
  }
});

/**
 * One owner per document, asserted on the rendered text.
 *
 * `@canonical/react-head`'s `<Head>` renders `<title>`, `<meta>` and `<link>`
 * as ordinary elements and lets React 19 hoist them into `<head>`, on the
 * server as much as on the client. React emits every `<title>` it is given and
 * HTML takes the *first* in tree order, so a second owner does not merge with
 * the page's title — it beats it. Two owners could creep in without any syntax
 * error: a `<Head>` added to an entry or a layout, or a `<title>` restored to
 * the HTML shell that the server renderer re-emits ahead of the hoisted tags.
 *
 * So: pages own the title, `Shell` (which both entries render) owns the
 * template that composes it, and the HTML shell owns a title only in the
 * client-only arm, where React inserts the page's ahead of it.
 */
describe("the rendered application has one document-title owner", () => {
  /** Occurrences of the `Head` element — `HeadProvider` deliberately excluded. */
  const countHead = (source: string) =>
    [...source.matchAll(/<Head[\s/>]/g)].length;

  const render = (rel: string, combo: (typeof combos)[number]) =>
    renderString(
      readFileSync(path.join(templatesDir, rel), "utf8"),
      varsFor(combo),
    );

  const pageTemplates = templates.filter((rel) =>
    /^src\/domains\/.+Page\.tsx\.ejs$/.test(rel),
  );

  it("has page templates to check", () => {
    expect(pageTemplates.length).toBeGreaterThan(0);
  });

  for (const combo of combos) {
    it(`${label(combo)}: every page renders exactly one <Head>`, () => {
      for (const rel of pageTemplates) {
        expect(countHead(render(rel, combo)), `${rel}`).toBe(1);
      }
    });

    it(`${label(combo)}: the route map owns one title, in its not-found page`, () => {
      // `routes.tsx` holds the layout wrappers AND the not-found route's
      // content, so it is the one file where a layout could quietly acquire a
      // second owner. Counting is not enough — moving the `<Head>` up into
      // `publicLayout` would keep the count at one — so the assertion also
      // says where it may appear: only from the not-found route onwards.
      const rendered = render("src/routes.tsx.ejs", combo);
      const notFound = rendered.search(
        /^(?:function NotFoundPage|const notFoundRoute)/m,
      );

      expect(notFound).toBeGreaterThan(-1);
      expect(countHead(rendered.slice(0, notFound))).toBe(0);
      expect(countHead(rendered)).toBe(1);
    });

    it(`${label(combo)}: Shell installs the template and nothing owns a title`, () => {
      const shell = render("src/Shell.tsx.ejs", combo);

      expect(shell).toContain(
        'import formatDocumentTitle from "./formatDocumentTitle.js";',
      );
      expect(shell).toContain(
        "<HeadProvider titleTemplate={formatDocumentTitle}>",
      );

      const owners = combo.spa
        ? ["src/Shell.tsx.ejs", "src/client/entry.tsx.ejs"]
        : [
            "src/Shell.tsx.ejs",
            "src/client/entry.tsx.ejs",
            "src/server/renderPage.tsx.ejs",
          ];
      for (const rel of owners) {
        expect(countHead(render(rel, combo)), rel).toBe(0);
      }
    });

    it(`${label(combo)}: the title template carries the application name`, () => {
      expect(render("src/formatDocumentTitle.ts.ejs", combo)).toContain(
        `\`\${pageTitle} — my-app\``,
      );
    });

    it(`${label(combo)}: the HTML shell titles itself only without a server`, () => {
      // Comments stripped first: both arms explain the rule in one, and the
      // explanation names the very element being looked for.
      const markup = render("index.html.ejs", combo).replace(
        /<!--[\s\S]*?-->/g,
        "",
      );

      expect(markup.includes("<title>")).toBe(combo.spa);
    });
  }
});

/**
 * Each @canonical/* dependency is pinned to the release line of the repository
 * that publishes it. pragma-web and pragma-core version independently, so a
 * web package pinned to the generator's own (pragma-core) version resolves to
 * an older minor line that lacks what the templates import.
 */
describe("the rendered package.json pins each repository's release line", () => {
  /** The only pragma-core packages a generated application depends on. */
  const CORE_PACKAGES = new Set(["@canonical/biome-config"]);

  for (const combo of combos) {
    it(`${label(combo)}: web packages take the web range, core the core range`, () => {
      const manifest = JSON.parse(
        renderString(
          readFileSync(path.join(templatesDir, "package.json.ejs"), "utf8"),
          varsFor(combo),
        ),
      ) as Record<string, Record<string, string> | undefined>;
      const pinned = Object.entries({
        ...manifest.dependencies,
        ...manifest.devDependencies,
      }).filter(([name]) => name.startsWith("@canonical/"));

      expect(pinned.length).toBeGreaterThan(0);
      for (const [name, range] of pinned) {
        expect(range, name).toBe(
          CORE_PACKAGES.has(name) ? "^0.0.0-test" : "^0.0.0-web-test",
        );
      }
    });
  }
});

/**
 * Storybook runs only while developing the application, so a production
 * install (`--production`) must not pull it, or its toolchain, in.
 */
describe("the rendered package.json keeps Storybook out of production dependencies", () => {
  for (const combo of combos) {
    it(`${label(combo)}: Storybook packages are devDependencies`, () => {
      const manifest = JSON.parse(
        renderString(
          readFileSync(path.join(templatesDir, "package.json.ejs"), "utf8"),
          varsFor(combo),
        ),
      ) as Record<string, Record<string, string> | undefined>;

      expect(manifest.devDependencies?.["@canonical/storybook-config"]).toBe(
        "^0.0.0-web-test",
      );
      expect(
        Object.keys(manifest.dependencies ?? {}).filter((name) =>
          name.includes("storybook"),
        ),
      ).toEqual([]);
    });

    it(`${label(combo)}: targets Storybook 11`, () => {
      const manifest = manifestFor(combo);

      expect(manifest.devDependencies.storybook).toMatch(/^\^11\./);
      expect(manifest.devDependencies["@storybook/react-vite"]).toMatch(
        /^\^11\./,
      );
      // Storybook 11 reads React props with the TypeScript API, which
      // TypeScript 7 has only from 7.1.
      expect(manifest.devDependencies.typescript).toMatch(/^\^7\.1\./);
      // `storybook dev` no longer opens a browser, and warns about the
      // removed `--no-open` flag.
      expect(manifest.scripts.storybook).not.toContain("--no-open");
    });
  }
});

/** The rendered package.json of one combination. */
function manifestFor(combo: Combo) {
  return JSON.parse(
    renderString(
      readFileSync(path.join(templatesDir, "package.json.ejs"), "utf8"),
      varsFor(combo),
    ),
  ) as {
    readonly imports: Record<string, string>;
    readonly scripts: Record<string, string>;
    readonly dependencies: Record<string, string>;
    readonly devDependencies: Record<string, string>;
    readonly patchedDependencies?: Record<string, string>;
  };
}

/** One rendered template of one combination. */
const renderFor = (rel: string, combo: Combo) =>
  renderString(
    readFileSync(path.join(templatesDir, rel), "utf8"),
    varsFor(combo),
  );

describe("the rendered application runs on one server stack", () => {
  for (const combo of combos.filter((c) => !c.spa)) {
    it(`${label(combo)}: only the ${combo.server} scripts and dependencies`, () => {
      const { scripts, dependencies, devDependencies } = manifestFor(combo);
      const other = combo.server === "bun" ? "express" : "bun";
      const names = Object.keys(scripts);

      expect(names).toContain(`dev:${combo.server}`);
      expect(names).toContain(`preview:${combo.server}`);
      expect(names.filter((name) => name.endsWith(`:${other}`))).toEqual([]);
      expect("express" in dependencies).toBe(combo.server === "express");
      expect("tsx" in devDependencies).toBe(combo.server === "express");
      expect("bun-types" in devDependencies).toBe(combo.server === "bun");
    });
  }

  for (const combo of combos.filter((c) => c.spa)) {
    it(`${label(combo)}: no server script and no server dependency`, () => {
      const { scripts, dependencies, devDependencies } = manifestFor(combo);

      expect(
        Object.keys(scripts).filter((name) => /:(bun|express)$/.test(name)),
      ).toEqual([]);
      expect("express" in dependencies).toBe(false);
      expect("@canonical/react-ssr" in dependencies).toBe(false);
      expect("bun-types" in devDependencies).toBe(false);
    });
  }
});

describe("the rendered application imports each barrel through one alias", () => {
  for (const combo of combos) {
    it(`${label(combo)}: no wildcard, one alias per domain`, () => {
      const { imports } = manifestFor(combo);

      expect(
        Object.keys(imports).filter((alias) => alias.includes("*")),
      ).toEqual([]);
      expect(
        Object.keys(imports)
          .filter((alias) => alias.startsWith("#domains/"))
          .map((alias) => alias.slice("#domains/".length)),
      ).toEqual(scaffoldedDomains(combo));
      expect("#relay" in imports).toBe(combo.relay);
      expect("#i18n" in imports).toBe(combo.intl);
    });
  }
});

describe("the rendered Relay layer compiles first and is never committed", () => {
  for (const combo of combos) {
    it(`${label(combo)}: the compiler, its output and the network library`, () => {
      const { scripts, dependencies, patchedDependencies } = manifestFor(combo);

      if (!combo.relay) {
        expect(
          Object.keys(scripts).filter((name) => name.includes("relay")),
        ).toEqual([]);
        expect(
          Object.keys(scripts).filter((name) => /^pre(?!view)/.test(name)),
        ).toEqual([]);
        expect(renderFor("biome.json.ejs", combo)).not.toContain(
          "__generated__",
        );
        expect(renderFor("gitignore.ejs", combo)).not.toContain(
          "__generated__",
        );
        return;
      }

      // The two named processes, after one compile.
      expect(scripts.predev).toBe("bun run relay");
      expect(scripts.dev).toBe("bun run --parallel relay:watch client");
      if (!combo.spa) {
        expect(scripts[`dev:${combo.server}`]).toBe(
          `bun run --parallel relay:watch server:${combo.server}`,
        );
      }
      for (const script of ["build:client", "check:ts", "test", "storybook"]) {
        expect(scripts[`pre${script}`], script).toBe("bun run relay");
      }
      // The library at its release, with no patch of its own.
      expect(dependencies["relay-runtime-network"]).toBe("0.1.2");
      expect(Object.keys(patchedDependencies ?? {})).toEqual(
        standaloneFor(combo)
          ? ["react-relay@21.0.1", "relay-runtime@21.0.1"]
          : [],
      );
      // The generated folders, excluded where the application can see it.
      expect(
        JSON.parse(renderFor("biome.json.ejs", combo)).files.includes,
      ).toContain("!**/__generated__");
      expect(renderFor("gitignore.ejs", combo)).toMatch(/^__generated__\/$/m);
    });
  }
});

describe("the rendered browser entry is written out step by step", () => {
  for (const combo of combos) {
    it(`${label(combo)}: ${combo.spa ? "renders" : "hydrates"} with the router's context`, () => {
      const entry = renderFor("src/client/entry.tsx.ejs", combo);

      expect(entry.includes("createRoot(")).toBe(combo.spa);
      expect(entry.includes("hydrateRoot(")).toBe(!combo.spa);
      // Only a server-rendered page carries records to read.
      expect(entry.includes("readInitialData")).toBe(!combo.spa);
      expect(entry.includes("records:")).toBe(combo.relay && !combo.spa);
      // The environment reaches every `warm` as the router's context.
      expect(entry.includes("context: { environment }")).toBe(combo.relay);
      expect(entry.includes('from "#relay"')).toBe(combo.relay);
    });
  }
});

describe("the rendered demo carries the page guard, and nothing else does", () => {
  for (const combo of combos) {
    it(`${label(combo)}: the guard ${combo.demo ? "guards /account" : "is left out"}`, () => {
      const routes = renderFor("src/routes.tsx.ejs", combo);

      expect(routes.includes("withAuth(")).toBe(combo.demo);
      expect(routes.includes("#domains/account")).toBe(combo.demo);
      if (!combo.demo) {
        expect(routes).toContain(
          "export const middleware: readonly RouteMiddleware[] = [];",
        );
        // An application that asked for the shell gets it, around its pages.
        expect(
          routes.includes("group(applicationLayout, marketingRoutes)"),
        ).toBe(combo.appShell);
      }
    });
  }
});

describe("the rendered README shows the two recipes", () => {
  for (const combo of combos) {
    it(`${label(combo)}: a page guard${combo.relay ? ", and a token or cookies" : ""}`, () => {
      const readme = renderFor("README.md.ejs", combo);

      expect(readme).toContain("### Adding a page guard");
      expect(
        readme.includes("### Sending a token or cookies to the graph"),
      ).toBe(combo.relay);
    });
  }
});

describe("the templates stand on their own", () => {
  it("never name the application they were first written from", () => {
    const every = readdirSync(templatesDir, { recursive: true })
      .map((entry) => String(entry))
      .filter((rel) => statSync(path.join(templatesDir, rel)).isFile());

    for (const rel of every) {
      const source = readFileSync(path.join(templatesDir, rel), "utf8");

      expect(source, rel).not.toMatch(/boilerplate-vite|reference app/i);
    }
  });
});
