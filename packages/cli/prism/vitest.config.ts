import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    include: ["src/**/*.test.ts"],
    // Many cases spawn the command line, some more than once, and a cold
    // spawn on a busy runner is regularly past vitest's 5 s default. The
    // ceiling is for that, as in pragma's suite: a case that needs longer
    // still sets its own.
    testTimeout: 30_000,
    // The spawning suites (safety.test.ts's storeless guards, the e2e
    // journeys) run the shipped entry, so the build globalSetup emits `dist/`
    // once if missing instead of failing with a null exit status.
    globalSetup: [
      "./src/testing/build.globalSetup.ts",
      // Allocates the run-level temp root BEFORE any worker starts and
      // removes it after the last one exits. `setupXdgIsolation.ts` reads it.
      "./src/testing/tempRoot.globalSetup.ts",
      // Builds the example distribution's graph snapshot into that root.
      "./src/testing/snapshot.globalSetup.ts",
    ],
    setupFiles: [
      "./src/testing/setupDistribution.ts",
      "./src/testing/setupXdgIsolation.ts",
      "./src/testing/setupCallChecking.ts",
      "./src/testing/setupOfflineRegistry.ts",
    ],
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [
        "**/index.ts",
        "**/*.test.ts",
        "**/*.d.ts",
        "**/types.ts",
        "**/bin.ts",
        // The program `run.ts` loads behind the entry: like `bin.ts` (which it
        // was), it runs in spawned processes the suite drives end to end, so
        // the in-process instrumentation cannot see it.
        "src/main.ts",
        // `serve`'s worker thread entry: it runs in worker threads the serve
        // tests start, where the in-process instrumentation cannot see it.
        "src/capabilities/serve/serveWorker.ts",
        // A declared check's worker thread entry, for the same reason.
        "src/capabilities/check/checkWorker.ts",
        "src/testing/**",
      ],
      // Ratcheted to the measured floor, rounded down. The gate sat at 50
      // while the suite really covered ~90, so forty points of headroom meant
      // any amount of new code could arrive uncovered and CI would say
      // nothing. These numbers move UP when a run beats them; they are not a
      // target to code down to.
      thresholds: {
        statements: 90,
        branches: 81,
        functions: 92,
        lines: 91,
      },
    },
  },
});
