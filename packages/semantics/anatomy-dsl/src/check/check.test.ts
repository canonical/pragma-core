import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MINIMAL,
  PRIMITIVE_NOT_LAST,
  PRIMITIVE_NOT_LAST_MESSAGE,
  VALID_FILE,
} from "../../testing/fixtures.js";
import check from "./check.js";

let dir: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "anatomy-dsl-check-api-"));
  mkdirSync(join(dir, "blocks", "button"), { recursive: true });
  mkdirSync(join(dir, "blocks", "node_modules"), { recursive: true });
  mkdirSync(join(dir, "empty"));
  writeFileSync(join(dir, "blocks", "button", "button.anatomy.yaml"), MINIMAL);
  writeFileSync(join(dir, "blocks", "card.anatomy.yaml"), PRIMITIVE_NOT_LAST);
  writeFileSync(join(dir, "blocks", "notes.yaml"), "not: an anatomy\n");
  writeFileSync(
    join(dir, "blocks", "node_modules", "dep.anatomy.yaml"),
    PRIMITIVE_NOT_LAST,
  );
  writeFileSync(join(dir, "secret.env"), "TOKEN=abc\n");
});

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("check", () => {
  it("reports a valid file with no finding", async () => {
    expect(await check([VALID_FILE])).toEqual({
      files: [VALID_FILE],
      findings: [],
    });
  });

  it("reads every anatomy file under a folder, relative to cwd", async () => {
    expect(await check(["blocks"], { cwd: dir })).toEqual({
      files: [
        join("blocks", "button", "button.anatomy.yaml"),
        join("blocks", "card.anatomy.yaml"),
      ],
      findings: [
        {
          severity: "failure",
          message: PRIMITIVE_NOT_LAST_MESSAGE,
          rule: "value.primitiveNotLast",
          file: join("blocks", "card.anatomy.yaml"),
          line: 4,
          column: 23,
        },
      ],
    });
  });

  it("reports a problem without a location as file, rule and message", async () => {
    expect(
      (await check([join("blocks", "notes.yaml")], { cwd: dir })).findings,
    ).toEqual([
      {
        severity: "failure",
        message: "An anatomy document is a mapping with one `node` key",
        rule: "anatomy.document",
        file: join("blocks", "notes.yaml"),
      },
    ]);
  });

  it("refuses a file that is not YAML without reading it", async () => {
    expect(await check(["secret.env"], { cwd: dir })).toEqual({
      files: [],
      findings: [
        {
          severity: "failure",
          message: "is not a YAML file",
          rule: "file.not-yaml",
          file: "secret.env",
        },
      ],
    });
  });

  it("reports a missing path by its error code and checks the rest", async () => {
    expect(
      await check(["missing.anatomy.yaml", "empty", VALID_FILE], { cwd: dir }),
    ).toEqual({
      files: [VALID_FILE],
      findings: [
        {
          severity: "failure",
          message: "cannot be read: ENOENT",
          rule: "file.unreadable",
          file: "missing.anatomy.yaml",
        },
        {
          severity: "failure",
          message: "holds no .anatomy.yaml file",
          rule: "file.no-anatomy",
          file: "empty",
        },
      ],
    });
  });

  it("reports a named file that cannot be read", async () => {
    const link = join(dir, "dangling.anatomy.yaml");
    symlinkSync(join(dir, "nowhere"), link);
    expect((await check([link])).findings).toEqual([
      {
        severity: "failure",
        message: "cannot be read: ENOENT",
        rule: "file.unreadable",
        file: link,
      },
    ]);
  });
});
