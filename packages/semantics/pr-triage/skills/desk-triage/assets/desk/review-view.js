(() => {
  const run = window.triageRun;
  const { el, byId, githubLink } = window.triageDesk;
  const shortlist = document.getElementById("review-shortlist");
  const stack = document.getElementById("review-stack");
  const anchor = (label, href) => {
    const link = el("a", label);
    link.href = href;
    return link;
  };
  const fold = (parent, level, title) => {
    const details = el("details");
    const summary = el("summary");
    const heading = el(level, title);
    summary.append(heading);
    const body = el(level === "h3" ? "section" : "div");
    if (level !== "h3") body.className = "review-fold-content";
    details.append(summary, body);
    parent.append(details);
    return { body, heading };
  };
  const text = (parent, value, empty) => {
    for (const line of (value || empty).split(/\n\n+/)) {
      const paragraph = el("p", line);
      paragraph.style.whiteSpace = "pre-wrap";
      parent.append(paragraph);
    }
  };
  const issueLinks = (parent, issues = []) => {
    issues.forEach((issue, i) => {
      if (i) parent.append(", ");
      parent.append(githubLink(issue.id, issue.url ?? byId.get(issue.id)?.url));
      if (issue.coverage) parent.append(` · ${issue.coverage}`);
    });
    if (!issues.length) parent.append("None verified");
  };

  run.reviews.forEach((review, i) => {
    const item = byId.get(review.id);
    const slug = `review-${review.id}`;
    const candidate = `candidate-${review.id}`;
    const row = el("tr");
    row.id = candidate;
    const label = el("td");
    label.append(githubLink(review.id, item.url), ` · ${item.title} `);
    const jump = anchor("↓", `#${slug}`);
    jump.setAttribute("aria-label", `Read review for ${review.id}`);
    label.append(jump);
    const linked = el("td");
    issueLinks(linked, review.issues);
    const action = el("td");
    action.append(el("strong", review.action), ` · ${review.why}`);
    if (review.conflict) action.append(el("p", `Conflict: ${review.conflict}`));
    row.append(label, linked, el("td", review.mergeability), action);
    shortlist.append(row);

    const { body, heading } = fold(stack, "h3", `${i + 1}. ${review.id} · ${item.title}`);
    heading.id = `${slug}-label`;
    body.id = slug;
    body.setAttribute("aria-labelledby", heading.id);
    const refs = el("p", `Reviewed head: ${review.head || "not recorded"} · Base: ${review.base || "not recorded"} · `);
    refs.append(anchor("Back to shortlist", `#${candidate}`));
    body.append(refs);
    if (!review.summary) body.append(el("p", "Shortlisted, not deeply reviewed yet."));
    const summary = fold(body, "h4", "1. Summary");
    text(summary.body, review.summary, "Review not recorded.");
    const findings = fold(body, "h4", "2. Issues Found");
    for (const [field, title] of [["blockers", "Critical / Blocker"], ["suggestions", "Suggestion / Improvement"], ["nitpicks", "Nitpick"]]) {
      const group = fold(findings.body, "h5", title);
      text(group.body, review[field], review.summary ? "None recorded." : "Not reviewed yet.");
    }
    const drafts = fold(body, "h4", "3. Draft Comments");
    text(drafts.body, review.comments, "No draft comments recorded.");
  });

  if (!run.reviews.length) {
    const row = el("tr");
    const cell = el("td", "No shortlist yet.");
    cell.colSpan = 4;
    row.append(cell);
    shortlist.append(row);
    stack.append(el("p", "No reviews recorded yet."));
  }
})();
