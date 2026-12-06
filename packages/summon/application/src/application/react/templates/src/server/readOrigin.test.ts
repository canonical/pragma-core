import { afterEach, describe, expect, it, vi } from "vitest";
import readOrigin from "./readOrigin.js";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("readOrigin", () => {
  it("defaults to localhost on the port", () => {
    expect(readOrigin(undefined, 5174)).toBe("http://localhost:5174");
  });

  it("keeps only the origin of ORIGIN, and says so once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    expect(readOrigin("https://example.com/base/", 5174)).toBe(
      "https://example.com",
    );
    expect(warn).toHaveBeenCalledOnce();
    expect(warn.mock.calls[0]?.[0]).toMatch(
      /ORIGIN "https:\/\/example\.com\/base\/" names more than an origin/,
    );
  });

  it("says nothing for an origin with or without its trailing slash", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    readOrigin("https://example.com", 5174);
    readOrigin("https://example.com/", 5174);

    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["/", "example.com", "ftp://example.com", ""])(
    "fails with a clear message for %j",
    (configured) => {
      expect(() => readOrigin(configured, 5174)).toThrow(
        /^ORIGIN must be an absolute http or https URL/,
      );
    },
  );
});
