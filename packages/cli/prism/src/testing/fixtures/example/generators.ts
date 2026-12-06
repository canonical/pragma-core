/**
 * The example distribution's `create` noun: summon's own generators, bound
 * the way a distribution binds them, and loaded from the generator packages
 * prism's tests depend on. Its projection is built once per run by
 * `snapshot.globalSetup.ts`, like the graph snapshot.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { GeneratorDefinition } from "@canonical/summon-core";
import type {
  CreateDeclaration,
  DistributionGenerators,
  GeneratorSurface,
} from "../../../kernel/distribution/types.js";
import { SNAPSHOT_DIR_ENV } from "./snapshot.js";

/** The file the built projection is written to, in the snapshot directory. */
export const GENERATOR_SURFACE_FILE = "generators.json";

export const exampleCreate: CreateDeclaration = {
  summary: "Scaffold components, packages, and apps",
  generators: [
    {
      noun: "component",
      paths: ["component/react", "component/svelte", "component/lit"],
      summary: "Scaffold a React, Svelte, or Lit component.",
      useWhen:
        "when asked to start a new React, Svelte or Lit component with its tests, stories and styles",
      example: { framework: "react", componentPath: "src/components/Button" },
      examples: [
        {
          args: "create component react src/components/Button",
          note: "React component with tests, stories, and styles",
        },
        {
          args: "create component svelte src/lib/Card --dry-run",
          note: "preview the files without writing",
        },
      ],
      choice: {
        name: "framework",
        doc: "Component framework — the tree segment (`create component <framework>`).",
      },
      output: { param: "componentPath" },
    },
    {
      noun: "package",
      paths: ["package"],
      summary: "Scaffold a new npm package for the monorepo.",
      useWhen: "when asked to start a new npm package inside the monorepo",
      example: { name: "@canonical/my-lib", type: "library" },
      examples: [
        { args: "create package --name @canonical/my-lib --type library" },
        { args: "create package --name @canonical/my-tool --no-run-install" },
      ],
    },
    {
      noun: "playground",
      paths: ["playground"],
      summary:
        "Scaffold a Storybook playground with the design system installed, to prototype components in.",
      useWhen:
        "when asked for a quick place to prototype or experiment with design-system components in Storybook, in React or Svelte",
      example: { playgroundPath: "my-prototype", framework: "react" },
      examples: [
        {
          args: "create playground my-prototype",
          note: "React, with ds-global and ds-global-form",
        },
        {
          args: "create playground my-prototype --framework svelte --packages ds-global,ds-app",
        },
      ],
      output: { param: "playgroundPath" },
    },
    {
      noun: "desk",
      paths: ["desk"],
      summary:
        "Start a desk: plain HTML pages, one tab per subject of a product's design.",
      useWhen:
        "when asked for one place to keep a product's design and its decisions",
      example: { deskPath: "desk", name: "Adoption tracker" },
      examples: [
        {
          args: 'create desk docs/desk --name "Adoption tracker"',
          note: "Info, with journeys, domain, frames and studio, each empty and saying what fills it",
        },
        { args: "create desk desk --tabs journeys,domain,studio" },
      ],
      output: { param: "deskPath" },
    },
    {
      noun: "application",
      paths: ["application/react", "application/svelte"],
      summary:
        "Scaffold a React or Svelte application with server rendering or a client-only SPA.",
      useWhen:
        "when asked to start a new React or Svelte application, server-rendered or client-only, with or without an application shell",
      example: { appPath: "my-app" },
      examples: [
        { args: "create application react my-app" },
        { args: "create application react my-app --relay" },
        { args: "create application react my-app --rendering spa" },
        { args: "create application react my-app --no-app-shell" },
        { args: "create application svelte my-app" },
      ],
      choice: {
        name: "framework",
        doc: "Application framework (defaults to React over MCP).",
        default: "react",
      },
      output: { param: "appPath" },
      refuse: [
        {
          path: "application/svelte",
          param: "relay",
          message:
            "Relay is not supported for Svelte applications. The --relay option is React-only.",
        },
      ],
    },
    {
      noun: "page",
      paths: ["page"],
      summary:
        "Add a React page to an existing domain or a SvelteKit page to an existing route.",
      useWhen:
        "when asked to add a page to an existing domain of an application scaffolded with create application",
      example: { pagePath: "invoices/detail" },
      examples: [
        {
          args: "create page invoices/detail",
          note: "writes src/domains/invoices/DetailPage.tsx and prints route examples",
        },
        {
          args: "create page invoices/detail --undo",
          note: "delete the page again",
        },
        {
          args: "create page invoices/detail --framework svelte",
          note: "creates src/routes/invoices/detail/+page.svelte",
        },
      ],
      // A page path is two name segments under the framework's root.
      output: {
        param: "pagePath",
        under: {
          param: "framework",
          roots: { svelte: "src/routes" },
          otherwise: "src/domains",
        },
      },
    },
  ],
  // `create component --framework` (R1): the framework became a path segment.
  retired: [
    {
      noun: "component",
      flag: "--framework",
      reason: "the framework is now a path segment",
      replacement: "create component <react|svelte|lit> [component-path]",
    },
  ],
};

/**
 * Load the example's generators, by command path.
 *
 * @returns Every generator summon's application, component and package
 *   packages export.
 */
export async function loadExampleGenerators(): Promise<
  Readonly<Record<string, GeneratorDefinition>>
> {
  const [application, component, packages] = await Promise.all([
    import("@canonical/summon-application"),
    import("@canonical/summon-component"),
    import("@canonical/summon-package"),
  ]);
  return {
    ...application.generators,
    ...component.generators,
    ...packages.generators,
  } as unknown as Readonly<Record<string, GeneratorDefinition>>;
}

/**
 * The example's generators, with the projection built for this run, or
 * `undefined` outside a test run.
 *
 * @returns The generators the example distribution declares.
 * @note Impure — reads the built projection.
 */
export function exampleGenerators(): DistributionGenerators | undefined {
  const dir = process.env[SNAPSHOT_DIR_ENV];
  if (dir === undefined) return undefined;
  const surface = JSON.parse(
    readFileSync(join(dir, GENERATOR_SURFACE_FILE), "utf-8"),
  ) as GeneratorSurface;
  return { surface, load: loadExampleGenerators };
}
