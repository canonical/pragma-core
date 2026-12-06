import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BIN_NAME, ENV_PREFIX } from "../../../constants.js";
import { bootRuntime } from "../../../kernel/runtime/boot.js";
import { checkPaths } from "./checkPaths.js";

const variable = `${ENV_PREFIX}_CACHE_DIR`;
afterEach(() => {
  delete process.env[variable];
});

describe("doctor paths", () => {
  it("prints every path, and which step of the lookup order chose each base folder", async () => {
    const cache = mkdtempSync(join(tmpdir(), "cache-"));
    process.env[variable] = cache;
    const cwd = mkdtempSync(join(tmpdir(), "cwd-"));
    const result = await checkPaths(
      bootRuntime({ llm: false, format: "plain", verbose: false }, cwd),
    );
    const byLabel = new Map(
      result.items?.map((item) => [item.label, item.detail]),
    );
    expect(byLabel.get("cache folder")).toBe(`${cache} — from ${variable}`);
    expect(byLabel.get("config folder")).toMatch(
      new RegExp(`/${BIN_NAME} .*from XDG_CONFIG_HOME$`),
    );
    expect(byLabel.get("npm tarballs")).toMatch(
      new RegExp(`^${join(cache, "npm")}`),
    );
    expect(byLabel.get("project config")).toBe("none here or above");
    expect(byLabel.has("global lock")).toBe(true);
    expect(result.status).toBe("pass");
  });

  it("ignores an empty or relative override", async () => {
    process.env[variable] = "relative/dir";
    const result = await checkPaths(
      bootRuntime({ llm: false, format: "plain", verbose: false }, tmpdir()),
    );
    expect(
      result.items?.find((item) => item.label === "cache folder")?.detail,
    ).toMatch(/from XDG_CACHE_HOME$/);
  });
});
