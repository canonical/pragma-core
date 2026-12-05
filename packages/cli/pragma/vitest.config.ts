import { configDefaults, defineConfig } from "vitest/config";

/**
 * The tests of this distribution's own data: its shipped graph, its surface,
 * its documentation and its shipped entry. They run the program from prism's
 * source with this distribution installed (`scripts/installDistribution.ts`),
 * through prism's test setup. No coverage: this package holds no code of its
 * own beyond its entry, and prism's suite covers the program.
 */
export default defineConfig({
  test: {
    globals: true,
    include: ["src/**/*.test.ts"],
    // The perf-budget TIMING tests run alone, in their own serial pass
    // (vitest.perf.config.ts / `test:perf`), never on CI (BUDGETS.md).
    exclude: [...configDefaults.exclude, "src/testing/perf/**"],
    globalSetup: [
      "./src/testing/build.globalSetup.ts",
      "../prism/src/testing/tempRoot.globalSetup.ts",
    ],
    setupFiles: [
      "./scripts/installDistribution.ts",
      "../prism/src/testing/setupXdgIsolation.ts",
      "../prism/src/testing/setupCallChecking.ts",
      "../prism/src/testing/setupOfflineRegistry.ts",
    ],
    environment: "node",
  },
});
