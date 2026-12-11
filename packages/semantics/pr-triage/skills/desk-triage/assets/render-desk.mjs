import { cpSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [input, output, mode, ...rest] = process.argv.slice(2);
if (!input || !output || (mode && mode !== "--refresh") || rest.length) {
  throw new Error("Usage: node render-desk.mjs <triage-run.json> <desk-directory> [--refresh]");
}

const run = JSON.parse(readFileSync(input, "utf8"));
const destination = resolve(output);
const dataPath = resolve(destination, "triage-data.js");
const need = (test, message) => {
  if (!test) throw new Error(`Invalid triage run: ${message}`);
};
if (mode === "--refresh") {
  const match = /^window\.triageRun = JSON\.parse\((.*)\);\n$/.exec(readFileSync(dataPath, "utf8"));
  need(match, "refusing to refresh a desk not created by this renderer");
  const previous = JSON.parse(JSON.parse(match[1]));
  for (const field of ["topicRules", "topicOverrides", "rulings", "questions"]) {
    run[field] ??= previous[field];
  }
}
const slug = /^[\w.-]+\/[\w.-]+$/;
need(typeof run.fetched === "string" && Number.isFinite(Date.parse(run.fetched)), "fetched must be a timestamp");
need(Array.isArray(run.repos) && run.repos.every((repo) => typeof repo === "string" && slug.test(repo)) && new Set(run.repos).size === run.repos.length, "repos must be unique owner/repo strings");
need(run.defaultBranches && run.repos.every((repo) => typeof run.defaultBranches[repo] === "string"), "defaultBranches must name each repository's default branch");
const prs = new Set();
const issues = new Set();
for (const [key, ids, kind] of [["prs", prs, "pull"], ["issues", issues, "issues"]]) {
  need(Array.isArray(run[key]), `${key} must be an array`);
  for (const item of run[key]) {
    const id = `${item.repo}#${item.number}`;
    need(run.repos.includes(item.repo) && Number.isInteger(item.number) && item.number > 0 && item.id === id, `bad id: ${id}`);
    need(item.url === `https://github.com/${item.repo}/${kind}/${item.number}`, `bad GitHub URL: ${id}`);
    need(!prs.has(id) && !issues.has(id), `duplicate id: ${id}`);
    need(typeof item.title === "string" && typeof item.created === "string" && Array.isArray(item.labels), `missing title, creation time or labels: ${id}`);
    if (kind === "pull") need(typeof item.base === "string" && typeof item.head === "string" && ["MERGEABLE", "CONFLICTING", "UNKNOWN"].includes(item.mergeable), `missing base, head or mergeability: ${id}`);
    else need(Array.isArray(item.assignees), `missing assignees: ${id}`);
    ids.add(id);
  }
}

need(Array.isArray(run.edges), "edges must be an array");
const parents = new Map();
for (const { kind, from, to } of run.edges) {
  need(prs.has(from) && ((kind === "stack" && prs.has(to)) || (kind === "link" && issues.has(to))), `unknown edge endpoint: ${from} → ${to}`);
  if (kind === "stack") {
    need(!parents.has(from), `multiple stack parents: ${from}`);
    parents.set(from, to);
  }
}
for (const [id] of parents) {
  const seen = new Set([id]);
  for (let parent = parents.get(id); parent; parent = parents.get(parent)) {
    need(!seen.has(parent), `cycle in stack: ${id}`);
    seen.add(parent);
  }
}
for (const [id, record] of Object.entries(run.research ?? {})) {
  need(prs.has(id) || issues.has(id), `unknown research id: ${id}`);
  need(record.current && typeof record.current.evidence === "string", `missing current evidence: ${id}`);
}
const reviewed = new Set();
for (const review of run.reviews ?? []) {
  need(prs.has(review.id) && !reviewed.has(review.id), `unknown or duplicate review: ${review.id}`);
  reviewed.add(review.id);
}
for (const id of run.sample ?? []) need(Object.hasOwn(run.research ?? {}, id), `unresearched sample: ${id}`);

// Double serialization keeps JSON as data, including keys such as __proto__.
const literal = JSON.stringify(JSON.stringify(run)).replaceAll("<", "\\u003c");
const script = `window.triageRun = JSON.parse(${literal});\n`;
if (mode === "--refresh") {
  const pending = `${dataPath}.${process.pid}.tmp`;
  writeFileSync(pending, script, { flag: "wx" });
  renameSync(pending, dataPath);
} else {
  // mkdir without recursive refuses any existing desk.
  mkdirSync(destination);
  cpSync(new URL("./desk/", import.meta.url), destination, { recursive: true, force: false });
  writeFileSync(dataPath, script, { flag: "wx" });
}
console.log(`Open ${resolve(destination, "index.html")}`);
