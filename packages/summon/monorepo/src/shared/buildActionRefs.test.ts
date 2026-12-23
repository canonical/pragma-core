import { describe, expect, it } from "vitest";
import buildActionRefs from "./buildActionRefs.js";
import {
  PRAGMA_CORE_CI,
  SHARED_ACTIONS,
  THIRD_PARTY_ACTIONS,
} from "./constants.js";

describe("buildActionRefs", () => {
  it("keys each shared action by its camel-case name, pinned to the core commit", () => {
    const refs = buildActionRefs();
    expect(refs.setupEnv).toBe(
      `canonical/pragma-core/ci/actions/setup-env@${PRAGMA_CORE_CI.sha} # ${PRAGMA_CORE_CI.tag}`,
    );
    expect(refs.computeTitleScopes).toBe(
      `canonical/pragma-core/ci/actions/compute-title-scopes@${PRAGMA_CORE_CI.sha} # ${PRAGMA_CORE_CI.tag}`,
    );
  });

  it("keys each third-party action by its name, pinned to its own commit", () => {
    const refs = buildActionRefs();
    const { checkout } = THIRD_PARTY_ACTIONS;
    expect(refs.checkout).toBe(
      `actions/checkout@${checkout.sha} # ${checkout.tag}`,
    );
  });

  it("returns one entry per action and nothing else", () => {
    expect(Object.keys(buildActionRefs())).toHaveLength(
      SHARED_ACTIONS.length + Object.keys(THIRD_PARTY_ACTIONS).length,
    );
  });
});
