import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type GeneratorDefinition,
  loadTemplateSync,
  template,
} from "@canonical/summon-core";
import {
  exec,
  exists,
  fail,
  flatMap,
  info,
  mkdir,
  sequence_,
  writeFile,
} from "@canonical/task";
import { generateDeskFiles } from "../desk/index.js";
import {
  PACKAGE_NAME,
  PRAGMA_WEB_VERSION,
  packageVersion,
  validateDeskPath,
} from "../shared/index.js";

export interface ContextAnswers {
  contextPath: string;
  name: string;
  topic: string;
  install?: boolean;
}

const source = fileURLToPath(new URL("../templates/context/", import.meta.url));
const title = (value: unknown) =>
  (typeof value === "string" && value.trim() !== "" && !/[\r\n]/.test(value)) ||
  "Enter a title on one line";

export const generator: GeneratorDefinition<ContextAnswers> = {
  meta: {
    name: "context",
    displayName: PACKAGE_NAME,
    version: packageVersion(),
    description:
      "Create a context repository with numbered topics and a collection of desks",
    help: `Start a context repository in a new directory. Open desks/index.html from disk.
The first topic includes an autonomous desk with Info, Ladder and Studio.
Use --install to run npm install once in desks/ for the shared interactive views.
Keep the collection with desk-context and individual desks with desk-assemble.`,
    examples: [
      'summon context product-context --name "Transit" --topic "Route planning"',
    ],
  },
  prompts: [
    {
      name: "contextPath",
      type: "text",
      positional: true,
      group: "Context",
      message: "Context directory:",
      default: "my-product-context",
      validate: validateDeskPath,
    },
    {
      name: "name",
      type: "text",
      group: "Context",
      message: "Collection name:",
      default: "My product",
      validate: title,
    },
    {
      name: "topic",
      type: "text",
      group: "Context",
      message: "First topic:",
      default: "Product foundations",
      validate: title,
    },
    {
      name: "install",
      type: "confirm",
      group: "Context",
      message: "Install shared desk components with npm?",
      default: false,
    },
  ],
  generate: (answers) => {
    const dir = answers.contextPath.trim().replace(/\/+$/, "");
    const name = answers.name.trim();
    const topic = answers.topic.trim();
    if (
      validateDeskPath(dir) !== true ||
      title(name) !== true ||
      title(topic) !== true
    )
      return fail({
        code: "INVALID_CONTEXT",
        message: "Choose a relative context directory and non-empty titles.",
      });
    const slug =
      topic
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .slice(0, 60)
        .replace(/^-|-$/g, "") || "product";
    const folder = `001.${slug}`;
    const root = `topics/${folder}`;
    const desk = `${root}/exhibits/01.desk`;
    const vars = { name, topic, folder, desk, version: PRAGMA_WEB_VERSION };
    const write = (
      file: string,
      dest = file.replace(/\.ejs$/, ""),
      extra: Record<string, string> = {},
    ) => {
      const loaded = loadTemplateSync(path.join(source, file));
      return template({
        source: loaded.source,
        content: loaded.content,
        dest: path.join(dir, dest),
        vars: { ...vars, ...extra },
      });
    };
    return flatMap(exists(dir), (present) => {
      if (present)
        return fail({
          code: "CONTEXT_DEST_EXISTS",
          message: `"${dir}" already exists. Choose a new directory or use desk-context to maintain it.`,
        });
      return sequence_([
        ...["", "desks", "tools", "topics", root, `${root}/exhibits`].map(
          (part) => mkdir(path.join(dir, part)),
        ),
        ...["decisions", "research", "plans"].flatMap((kind) => [
          mkdir(path.join(dir, root, kind)),
          writeFile(path.join(dir, root, kind, ".gitkeep"), ""),
        ]),
        write("README.md.ejs"),
        write("AGENTS.md"),
        write("INDEX.md.ejs"),
        write("topic.md.ejs", `${root}/README.md`),
        writeFile(
          path.join(dir, ".gitignore"),
          "/desks/node_modules/\n/desks/runtime/\n",
        ),
        write("package.json.ejs", "desks/package.json"),
        ...["runtime.mjs", "shell.js", "collection.css", "favicon.svg"].map(
          (f) => write(f, `desks/${f}`),
        ),
        ...["context.mjs", "check-desks.mjs", "serve.mjs"].map((f) =>
          write(f, `tools/${f}`),
        ),
        ...Object.entries({
          "index.html": "All desks",
          "pages.html": "All pages",
          "plans.html": "All plans",
        }).map(([file, view]) =>
          write("directory.html.ejs", `desks/${file}`, { view }),
        ),
        generateDeskFiles(path.join(dir, desk), topic, ["ladder", "studio"], {
          collection: true,
        }),
        ...(answers.install
          ? [
              exec(
                "npm",
                ["install", "--no-audit", "--no-fund"],
                path.join(dir, "desks"),
              ),
            ]
          : []),
        info(`Open ${path.join(dir, "desks/index.html")} from disk.`),
        info("Run node tools/context.mjs check from the context root."),
      ]);
    });
  },
};
export default generator;
