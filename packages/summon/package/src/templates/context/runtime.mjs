// Expose only the browser distribution to the collection. HTML works without it.
import { copyFileSync, mkdirSync } from "node:fs";

const source = new URL(
  ".",
  import.meta.resolve("@canonical/lit-desk/desk.css"),
);
const output = new URL("./runtime/", import.meta.url);
mkdirSync(output, { recursive: true });
for (const file of ["desk.css", "desk.js", "NOTICE.txt"]) {
  copyFileSync(new URL(file, source), new URL(file, output));
}
