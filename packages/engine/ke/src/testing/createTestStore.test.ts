import { existsSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import createTestStore from "./createTestStore.js";

describe("createTestStore().cleanup()", () => {
  it("removes the temp files", async () => {
    const { tmpDir, cleanup } = await createTestStore();
    expect(existsSync(tmpDir)).toBe(true);

    cleanup();

    expect(existsSync(tmpDir)).toBe(false);
  });

  it("releases the store", async () => {
    const { store, cleanup } = await createTestStore();
    expect(store.size).toBeGreaterThan(0);

    cleanup();

    expect(() => store.size).toThrow(
      "ke: cannot read size of a released store",
    );
  });

  it("does nothing the second time", async () => {
    const { tmpDir, cleanup } = await createTestStore();
    cleanup();

    expect(() => cleanup()).not.toThrow();
    expect(existsSync(tmpDir)).toBe(false);
  });

  it("removes the temp files of a store that was already released", async () => {
    const { store, tmpDir, cleanup } = await createTestStore();
    store[Symbol.dispose]();

    expect(() => cleanup()).not.toThrow();
    expect(existsSync(tmpDir)).toBe(false);
  });

  it("removes the temp files of a store that could not be released", async () => {
    const { store, tmpDir, cleanup } = await createTestStore();
    const release = vi
      .spyOn(Object.getPrototypeOf(store), Symbol.dispose)
      .mockImplementationOnce(() => {
        throw new Error("not released");
      });

    expect(() => cleanup()).toThrow("not released");
    expect(existsSync(tmpDir)).toBe(false);

    release.mockRestore();
    store[Symbol.dispose]();
  });
});
