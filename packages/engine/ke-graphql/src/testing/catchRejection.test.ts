import { describe, expect, it } from "vitest";
import catchRejection from "./catchRejection.js";

describe("catchRejection", () => {
  it("returns what the promise rejects with", async () => {
    const reason = new Error("refused");

    expect(await catchRejection(Promise.reject(reason))).toBe(reason);
  });

  it("throws when the promise resolves", async () => {
    await expect(catchRejection(Promise.resolve())).rejects.toThrow(
      "the promise did not reject",
    );
  });
});
