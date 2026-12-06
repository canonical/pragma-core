/**
 * Formatters for `add`, `remove`, `update` and `init` — plain, llm, json.
 */

import type { Formatters } from "../../kernel/spec/index.js";
import type { InitData, PackageChange, PackagesData } from "./types.js";

/** One change in words. */
function changeLine(change: PackageChange): string {
  if (change.from === undefined) return `added ${change.name} @ ${change.to}`;
  if (change.to === undefined) return `removed ${change.name}`;
  return `moved ${change.name} ${change.from} → ${change.to}`;
}

/** The formatters of the three lock-writing verbs, headed by the verb. */
export function packagesFormatters(verb: string): Formatters<PackagesData> {
  return {
    plain(data) {
      return [
        ...(data.changes.length === 0
          ? ["No pin changed."]
          : data.changes.map((change) => `${changeLine(change)}.`)),
        `Lock: ${data.lockPath}`,
        data.contentHash === ""
          ? "Nothing built yet."
          : `${data.reused ? "Reused" : "Built"} pack ${data.contentHash.slice(0, 12)} from ${data.packs.length} package(s).`,
      ].join("\n");
    },
    llm(data) {
      return [
        `# ${verb}`,
        `- Lock (${data.scope}): ${data.lockPath}`,
        `- Pack: ${data.contentHash.slice(0, 12)}`,
        ...data.changes.map((change) => `- ${changeLine(change)}`),
      ].join("\n");
    },
    json(data) {
      return JSON.stringify(data);
    },
  };
}

/** The formatters of `init`. */
export const initFormatters: Formatters<InitData> = {
  plain(data) {
    return [
      `Created the package ${data.name} in ${data.dir}:`,
      ...data.created.map((path) => `  ${path}`),
    ].join("\n");
  },
  llm(data) {
    return [
      `# init`,
      `- Package: ${data.name}`,
      `- Folder: ${data.dir}`,
      ...data.created.map((p) => `- ${p}`),
    ].join("\n");
  },
  json(data) {
    return JSON.stringify(data);
  },
};
