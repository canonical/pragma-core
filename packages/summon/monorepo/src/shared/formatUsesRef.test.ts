import { describe, expect, it } from "vitest";
import formatUsesRef from "./formatUsesRef.js";

const pin = {
  repository: "canonical/pragma-core",
  sha: "0123456789abcdef0123456789abcdef01234567",
  tag: "v1.2.3",
};

describe("formatUsesRef", () => {
  it("pins the repository's root action with its tag as a comment", () => {
    expect(formatUsesRef(pin)).toBe(
      "canonical/pragma-core@0123456789abcdef0123456789abcdef01234567 # v1.2.3",
    );
  });

  it("pins an action inside the repository by its path", () => {
    expect(formatUsesRef(pin, "ci/actions/setup-env")).toBe(
      "canonical/pragma-core/ci/actions/setup-env@0123456789abcdef0123456789abcdef01234567 # v1.2.3",
    );
  });
});
