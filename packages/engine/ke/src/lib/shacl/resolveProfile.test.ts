import { describe, expect, it } from "vitest";
import resolveProfile from "./resolveProfile.js";

describe("resolveProfile", () => {
  it("picks SHACL 1.2 by default and SHACL 1.0 when named", () => {
    expect(resolveProfile().name).toBe("shacl-1.2");
    expect(resolveProfile("shacl-1.2").name).toBe("shacl-1.2");
    expect(resolveProfile("shacl-1.0").name).toBe("shacl-1.0");
  });

  it("refuses an unknown profile", () => {
    expect(() => resolveProfile("shacl-2" as "shacl-1.2")).toThrow(
      'unknown profile "shacl-2"',
    );
  });
});
