(() => {
  const run = window.triageRun;
  const flow = document.querySelector(".flow");
  const svg = flow.querySelector("svg");
  const set = (id, state, text) => {
    const badge = document.getElementById(`progress-${id}`);
    badge.textContent = text;
    badge.closest(".step").dataset.progress = state;
  };
  set("observe", "done", "snapshot fetched");
  set("group", "done", "rules applied");
  set("validate", "doing", "check with maintainer");
  set("sample", run.sample.length ? "done" : "pending", `${run.sample.length} sample items`);
  set("triage", run.reviews.length ? "doing" : "pending", `${run.reviews.length} shortlisted`);

  const draw = () => {
    svg.querySelectorAll(".edge").forEach((edge) => edge.remove());
    const origin = flow.getBoundingClientRect();
    for (const step of flow.querySelectorAll("[data-next]")) {
      const a = step.getBoundingClientRect();
      for (const id of step.dataset.next.split(" ")) {
        const b = document.getElementById(id).getBoundingClientRect();
        const x0 = a.left + a.width / 2 - origin.left;
        const x1 = b.left + b.width / 2 - origin.left;
        const y0 = a.bottom - origin.top;
        const y1 = b.top - origin.top - 2;
        const mid = (y0 + y1) / 2;
        const edge = document.createElementNS("http://www.w3.org/2000/svg", "path");
        edge.setAttribute("class", "edge");
        edge.setAttribute("d", `M${x0} ${y0} C${x0} ${mid} ${x1} ${mid} ${x1} ${y1}`);
        svg.append(edge);
      }
    }
  };
  draw();
  new ResizeObserver(draw).observe(flow);
})();
