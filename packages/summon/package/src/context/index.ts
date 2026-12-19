import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
  type GeneratorDefinition,
  loadTemplateSync,
  template,
} from "@canonical/summon-core";
import {
  exists,
  fail,
  flatMap,
  info,
  mkdir,
  sequence_,
  writeFile,
} from "@canonical/task";
import {
  type Delivery,
  deliveryInfo,
  deliveryPrompts,
  deskFiles,
  generateDeskFiles,
} from "../desk/index.js";
import {
  PACKAGE_NAME,
  packageVersion,
  validateDeskPath,
} from "../shared/index.js";

export interface ContextAnswers extends Delivery {
  contextPath: string;
  name: string;
  topic: string;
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
For an HTTP preview, run node tools/serve.mjs from the new repository root.
The first topic includes an autonomous desk with Info, Studio and Plan.
Pinned styles and controls load from cdn.jsdelivr.net. Use --local for npm or --plain for HTML and CSS.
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
    ...deliveryPrompts(),
  ],
  generate: (answers) => {
    if (answers.plain && answers.local)
      return fail({
        code: "DESK_DELIVERY",
        message: "Choose either --plain or --local.",
      });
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
    const vars = {
      name,
      topic,
      folder,
      desk,
      plain: answers.plain,
      local: answers.local,
    };
    const base = path.join(dir, "desks");
    const { assets, page } = deskFiles(
      base,
      name,
      [
        { key: "home", label: "All desks", url: "index.html" },
        { key: "plans", label: "All plans", url: "plans.html" },
        {
          key: "001",
          label: topic,
          url: `../${desk}/index.html`,
          icon: `../${desk}/favicon.svg`,
        },
      ],
      answers,
    );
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
        write("INDEX.md.ejs"),
        write("topic.md.ejs", `${root}/README.md`),
        deliveryInfo(answers, base),
        ...assets,
        ...["context.mjs", "check-desks.mjs", "serve.mjs"].map((f) =>
          write(f, `tools/${f}`),
        ),
        ...Object.entries({
          "index.html": "All desks",
          "plans.html": "All plans",
        }).map(([file, view]) =>
          page(
            file,
            view,
            loadTemplateSync(path.join(source, "directory.html.ejs")),
            { ...vars, view },
          ),
        ),
        generateDeskFiles(
          path.join(dir, desk),
          topic,
          ["studio", "plan"],
          answers,
          true,
        ),
        info(`Open ${path.join(dir, "desks/index.html")} from disk.`),
        info("Run node tools/context.mjs check from the context root."),
      ]);
    });
  },
};
export default generator;
