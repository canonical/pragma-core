import { readFile, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const types = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".json": "application/json",
  ".md": "text/plain",
};
const port = Number(process.argv[2] ?? 4110);
createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname === "/") {
      res.writeHead(302, { location: "/desks/index.html" }).end();
      return;
    }
    const asset =
      /^\/desks\/node_modules\/@canonical\/(?:styles\/src\/desk\.css|lit-desk\/dist\/(?:desk|reading)\.js)$/.test(
        url.pathname,
      );
    const file = await realpath(join(root, decodeURIComponent(url.pathname)));
    const parts = relative(root, file).split(sep);
    const type = types[extname(file)];
    if (
      !type ||
      (!asset &&
        (!["desks", "topics"].includes(parts[0]) ||
          parts.some((p) => p.startsWith(".") || p === "node_modules")))
    )
      throw Error();
    const data = await readFile(file);
    res
      .writeHead(200, { "content-type": type, "cache-control": "no-store" })
      .end(data);
  } catch {
    res.writeHead(404).end("Not found");
  }
}).listen(port, "127.0.0.1", () =>
  console.log(`http://127.0.0.1:${port}/desks/index.html`),
);
