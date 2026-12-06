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
    // Nearly every case here boots pragma's whole shipped graph (the embedded
    // snapshot, ~30,000 triples), and this suite now runs beside prism's in
    // the same workspace run, so a cold boot is regularly past vitest's 5 s
    // default on a busy runner. The ceiling is for the boot, not for slowness:
    // a case that needs longer still sets its own.
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
