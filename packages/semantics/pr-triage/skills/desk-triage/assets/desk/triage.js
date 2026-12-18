(() => {
  const run = window.triageRun;
  if (!run) return;
  const el = (tag, text) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    return node;
  };
  const byId = new Map([...run.prs, ...run.issues].map((item) => [item.id, item]));
  const githubLink = (text, url) => {
    if (!url) return el("span", text);
    let target;
    try {
      target = new URL(url);
    } catch {
      return el("span", text);
    }
    if (target.origin !== "https://github.com" || target.username || target.password) return el("span", text);
    const link = el("a", text);
    link.href = target.href;
    return link;
  };
  window.triageDesk = { el, byId, githubLink };
  run.topicRules ??= window.triageTopicRules ?? [];
  run.topicOverrides ??= {};
  run.research ??= {};
  run.reviews ??= [];
  run.sample ??= [];

  const totals = `${run.prs.length} pull requests · ${run.issues.length} issues · ${Object.keys(run.research).length} researched · ${run.reviews.filter((r) => r.summary).length} deeply reviewed`;
  const write = (id, text) => {
    const target = document.getElementById(id);
    if (target) target.textContent = text;
  };
  const list = (id, entries, empty) => {
    const target = document.getElementById(id);
    if (!target) return;
    if (!entries?.length) {
      target.append(el("p", empty));
      return;
    }
    const ul = el("ul");
    for (const entry of entries) ul.append(el("li", entry));
    target.append(ul);
  };
  write("scope-repositories", run.repos.join(", ") || "No repositories recorded.");
  write("scope-counts", totals);
  write("scope-fetched", run.fetched ? `Observed ${run.fetched}.` : "Observation time not recorded.");
  list("scope-limits", run.limits, "No limitations recorded.");
  list("scope-rulings", run.rulings, "No confirmed rulings recorded.");
  list("scope-questions", run.questions, "No open questions recorded.");
  write("progress-counts", totals);
  write("progress-remaining", `${byId.size - Object.keys(run.research).length} items have no research record. Research is not approval to merge or close.`);
})();
