import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (file) => readFileSync(file, "utf8");
const check = (dir, url) => {
  if (/^(?:[a-z]+:|#|\/\/)/i.test(url)) return;
  const file = resolve(dir, decodeURIComponent(url.split(/[?#]/)[0]));
  if (!statSync(file, { throwIfNoEntry: false })?.isFile())
    throw Error(`Missing ${relative(root, file)}`);
  return file;
};
const homes = new Set();
const deskRoot = join(root, "desks");
function walk(dir) {
  function links(items) {
    for (const item of items) {
      if (item.url) check(dir, item.url);
      if (item.icon) check(dir, item.icon);
      if (item.items) links(item.items);
    }
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name);
    if (entry.isDirectory() && entry.name !== "node_modules") walk(file);
    if (!entry.isFile()) continue;
    if (entry.name === "desk.js") {
      const json = read(file).match(/^const desk = (\{[\s\S]*?^\});/m)?.[1];
      if (!json) throw Error(`Invalid descriptor in ${file}`);
      const desk = JSON.parse(json);
      check(dir, desk.icon);
      links(desk.navigationItems);
    }
    if (!entry.name.endsWith(".html")) continue;
    for (const [, href] of read(file).matchAll(
      /<a\b[^>]*?\bhref=["']([^"']+)["']/gi,
    )) {
      const dest = check(dir, href);
      if (file === join(deskRoot, "index.html")) homes.add(dest);
    }
    if (
      dir !== deskRoot &&
      entry.name === "index.html" &&
      /[.]desk$/.test(dir) &&
      !homes.has(file)
    )
      throw Error(`${relative(root, file)} missing from All desks`);
  }
}
walk(deskRoot);
walk(join(root, "topics"));
