import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertGitArgument, cloneRef, fetchRevision } from "./gitOps.js";

const dest = () => join(mkdtempSync(join(tmpdir(), "git-")), "checkout");

describe("git is never handed an option or a disallowed transport", () => {
  it("refuses a URL or ref beginning with -, before git runs", () => {
    expect(() =>
      assertGitArgument("--upload-pack=touch /tmp/x", "git URL"),
    ).toThrow(/begins with "-"/);
    expect(() => cloneRef("-oProxyCommand=evil", "main", dest())).toThrow(
      /begins with "-"/,
    );
    expect(() => fetchRevision("file:///x", "--exec=evil", dest())).toThrow(
      /begins with "-"/,
    );
    expect(() => assertGitArgument("a\nb", "git ref")).toThrow(
      /control character/,
    );
  });

  it("refuses the ext transport, which runs a command", () => {
    expect(() =>
      fetchRevision("ext::sh -c 'touch pwned'", "HEAD", dest()),
    ).toThrow(/transport 'ext' not allowed|not allowed/);
  });
});
