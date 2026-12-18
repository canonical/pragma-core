// The item view: one pull request or issue in two layers. The first holds what is needed to decide (what it is,
// whether it still holds, what to do); the second, folded, holds the rest. Shared by Sample and Topics.
// Item research comes from the saved triage run.
(() => {
  const el = (name, attrs = {}, text) => {
    const made = document.createElement(name);
    for (const [k, v] of Object.entries(attrs)) made.setAttribute(k, v);
    if (text !== undefined) made.textContent = text;
    return made;
  };
  const statusClass = (status) => (status === "current" ? "ok" : status === "unclear" ? "" : "warn");
  const firstSentence = (text) => (text.match(/^.*?[.!?](\s|$)/)?.[0] ?? text).trim();
  const part = (into, title, content) => {
    into.append(el("h4", {}, title), typeof content === "string" ? el("p", {}, content) : content);
  };

  const view = (item) => {
    const root = el("div", { class: "item-view" });
    const decide = el("div", { class: "item-decide" });
    const context = el("div", { class: "item-col" });
    const verdict = el("div", { class: "item-col" });
    decide.append(context, verdict);
    root.append(decide);
    part(context, "About", item.about);
    const up = el("p");
    up.append(el("span", { class: `tag ${statusClass(item.current.status)}` }, item.current.status), " ", firstSentence(item.current.evidence));
    part(context, "Up to date", up);
    const rec = el("p");
    rec.append(el("span", { class: "action" }, item.action), ` · ${item.actionWhy}`);
    part(verdict, "Recommendation", rec);
    const steps = el("ol");
    for (const step of (item.nextSteps ?? [])) steps.append(el("li", {}, step));
    verdict.append(steps);
    const followUp = item.followUp ?? {};
    part(verdict, "Next step", followUp.nextStep || "Not recorded");
    part(verdict, "Owner", followUp.owner || "Unassigned");
    part(verdict, "Check-back date", followUp.date || "Unscheduled");
    if (item.conflict) part(verdict, "Recommendation conflict", item.conflict);

    const zoom = el("details", { class: "item-zoom" });
    zoom.append(el("summary", {}, "Zoom in: what was done, evidence, facts, standards"));
    const deep = el("div", { class: "item-view" });
    part(deep, "What has been done", item.done);
    part(deep, "Up to date: the evidence", item.current.evidence);
    const facts = el("dl");
    for (const [k, label] of [["author", "Author"], ["owner", "Owner"], ["opened", "Opened"], ["lastActivity", "Last activity"], ["state", "State"], ["links", "Links"]]) {
      if (item.facts?.[k]) facts.append(el("dt", {}, label), el("dd", {}, item.facts?.[k]));
    }
    part(deep, "Facts", facts);
    if (item.standards && item.standards !== "n/a") part(deep, "Code standards", item.standards);
    if (item.lesson) part(deep, "Candidate rule", item.lesson);
    if (item.researched) deep.append(el("p", { class: "quiet" }, `Researched ${item.researched}, read-only.`));
    zoom.append(deep);
    root.append(zoom);
    return root;
  };

  const all = new Map();
  for (const [id, item] of Object.entries(window.triageRun?.research ?? {})) all.set(id, item);

  window.triageItemView = { view, statusClass, get: (id) => all.get(id), count: () => all.size };
})();
