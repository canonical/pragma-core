import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const topics = join(root, "topics");
const rows = ["# Topics", ""];
const used = new Set();
for (const name of readdirSync(topics).sort()) {
  if (name.startsWith(".")) continue;
  const id = /^(\d{3})\.[a-z0-9-]+$/.exec(name)?.[1];
  if (!id || used.has(id))
    throw Error(`Invalid or repeated topic number in ${name}`);
  used.add(id);
  const file = `topics/${name}/README.md`;
  const title = readFileSync(join(root, file), "utf8")
    .match(/^# (.+)$/m)?.[1]
    .trim();
  if (!title) throw Error(`Missing title in ${file}`);
  rows.push(
    "- [" +
      id +
      " · " +
      title.replace(/([\\[\]])/g, "\\$1") +
      "](" +
      file +
      ")",
  );
}
const index = join(root, "INDEX.md");
const current = existsSync(index)
  ? readFileSync(index, "utf8").replaceAll("\r\n", "\n")
  : "";
const stamp = current.match(/^<!-- Scaffolded by .* -->\n\n/)?.[0] ?? "";
const output = `${stamp + rows.join("\n")}\n`;
switch (process.argv[2]) {
  case "index":
    writeFileSync(index, output);
    break;
  case "check":
    if (current !== output)
      throw Error("Stale INDEX.md. Run node tools/context.mjs index");
    await import("./check-desks.mjs");
    break;
  default:
    throw Error(
      "Run node tools/context.mjs check or node tools/context.mjs index",
    );
}
