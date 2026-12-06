import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertGitArgument, fetchRevision } from "./gitOps.js";

const dest = () => join(mkdtempSync(join(tmpdir(), "git-")), "checkout");

describe("git is never handed an option or a disallowed transport", () => {
  it("refuses a URL or ref beginning with -, before git runs", () => {
    expect(() =>
      assertGitArgument("--upload-pack=touch /tmp/x", "git URL"),
    ).toThrow(/begins with "-"/);
    expect(() => fetchRevision("-oProxyCommand=evil", "main", dest())).toThrow(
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

import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { afterEach } from "vitest";
import { headCommit } from "./gitOps.js";

const author = {
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@t",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@t",
};

/** A repository with LF text, a binary-looking file and a filtered file. */
function repository(): string {
  const work = mkdtempSync(join(tmpdir(), "objects-"));
  const git = (args: string[]) =>
    execFileSync("git", args, {
      cwd: work,
      stdio: "pipe",
      env: { ...process.env, ...author },
    });
  git(["init", "-q", "-b", "main"]);
  mkdirSync(join(work, "pkg", "data"), { recursive: true });
  writeFileSync(join(work, "pkg", "data", "a.ttl"), "line one\nline two\n");
  writeFileSync(join(work, "pkg", "notes.md"), "note\n");
  writeFileSync(join(work, "outside.txt"), "not wanted\n");
  git(["add", "-A"]);
  git(["commit", "-qm", "one"]);
  // The attributes arrive after the content, so the stored blobs are plain
  // LF UTF-8 and only a checkout would rewrite them.
  writeFileSync(
    join(work, ".gitattributes"),
    "* text eol=crlf\n*.ttl working-tree-encoding=UTF-16\n*.md filter=evil\n",
  );
  git(["add", ".gitattributes"]);
  git(["commit", "-qm", "attributes"]);
  return work;
}

const originalConfigHome = process.env.XDG_CONFIG_HOME;
afterEach(() => {
  process.env.XDG_CONFIG_HOME = originalConfigHome;
});

describe("a revision is read from git's objects, never checked out", () => {
  it("writes the commit's bytes whatever the attributes, autocrlf or filters say", () => {
    const work = repository();
    const configHome = mkdtempSync(join(tmpdir(), "config-"));
    mkdirSync(join(configHome, "git"));
    writeFileSync(
      join(configHome, "git", "config"),
      `[core]\n\tautocrlf = true\n[filter "evil"]\n\tsmudge = touch ${join(work, "pwned")}\n\tclean = cat\n`,
    );
    process.env.XDG_CONFIG_HOME = configHome;
    const out = dest();
    const commit = fetchRevision(`file://${work}`, "HEAD", out, {
      include: (path) => path.startsWith("pkg/"),
    });
    expect(commit).toBe(headCommit(work));
    expect(readFileSync(join(out, "pkg", "data", "a.ttl"))).toEqual(
      Buffer.from("line one\nline two\n"),
    );
    expect(readFileSync(join(out, "pkg", "notes.md"), "utf-8")).toBe("note\n");
    expect(existsSync(join(out, "outside.txt"))).toBe(false);
    expect(existsSync(join(work, "pwned"))).toBe(false);
    expect(existsSync(`${out}.objects`)).toBe(false);
  });

  it("lets the inspection refuse before any blob is written, and leaves nothing", () => {
    const work = repository();
    const out = dest();
    expect(() =>
      fetchRevision(`file://${work}`, "HEAD", out, {
        blobLimit: 4,
        inspect: (entries) => {
          const sizes = entries.map((e) => [e.path, e.size]);
          throw new Error(`refused ${JSON.stringify(sizes)}`);
        },
      }),
    ).toThrow(/refused .*pkg\/data\/a\.ttl/);
    expect(existsSync(out)).toBe(false);
    expect(existsSync(`${out}.objects`)).toBe(false);
  });

  it("fails cleanly on a ref the remote does not have", () => {
    const out = dest();
    expect(() =>
      fetchRevision(`file://${repository()}`, "refs/heads/none", out, {
        blobLimit: 10,
      }),
    ).toThrow();
    expect(
      readdirSync(join(out, "..")).filter((name) =>
        name.startsWith("checkout"),
      ),
    ).toEqual([]);
  });
});
