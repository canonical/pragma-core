import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const directory = join(root, "desks");
const topics = join(root, "topics");
const read = (file) => readFileSync(file, "utf8");
const check = (file) => {
  if (!existsSync(file)) throw Error(`Missing ${relative(root, file)}`);
};
function links(name) {
  const files = new Set();
  for (const [, href] of read(join(directory, name)).matchAll(
    /<a\b[^>]*?\bhref=["']([^"']+)["']/gi,
  )) {
    if (/^(?:[a-z]+:|#|\/\/)/i.test(href)) continue;
    const target = resolve(
      directory,
      decodeURIComponent(href.split(/[?#]/)[0]),
    );
    check(target);
    files.add(target);
  }
  return files;
}
for (const asset of ["shell.js", "collection.css", "favicon.svg"])
  check(join(directory, asset));
if (existsSync(join(directory, "runtime"))) {
  for (const asset of ["desk.js", "desk.css", "NOTICE.txt"])
    check(join(directory, "runtime", asset));
}
const desks = links("index.html");
const pages = links("pages.html");
const plans = links("plans.html");
let count = 0;
for (const name of readdirSync(topics, { recursive: true })) {
  const file = join(topics, name);
  if (name.endsWith(".html") && !pages.has(file))
    throw Error(`${name} missing from All pages`);
  if (basename(name) !== "desk.js") continue;
  const json = read(file).match(/^window\.desk\s*=\s*(\{[\s\S]*?^\});/m)?.[1];
  if (!json) throw Error(`Invalid desk declaration in ${name}`);
  const { tabs, archive = [] } = JSON.parse(json);
  const folder = dirname(file);
  if (!desks.has(join(folder, "index.html")))
    throw Error(`${name} missing from All desks`);
  for (const tab of [...tabs, ...archive]) {
    for (const page of [tab, ...(tab.sub ?? [])])
      check(resolve(folder, page.file));
    if (
      tab.id === "ladder" &&
      tabs.includes(tab) &&
      !plans.has(resolve(folder, tab.file))
    )
      throw Error(`${name} missing from All plans`);
  }
  count++;
}
if (!count) throw Error("Missing desk declarations");
console.log(`Checked ${count} desk(s).`);
