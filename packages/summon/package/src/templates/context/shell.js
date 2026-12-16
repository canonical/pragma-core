// A classic script so opening a page from disk works without fetch.
(() => {
  const base = new URL(".", document.currentScript.src);
  const home = new URL("index.html", base).href;
  const nav = document.querySelector("[data-desk-nav]");
  const local = window.desk;
  const page = (a) => ({ label: a.textContent.trim(), url: a.href });
  if (local) {
    const back = document.createElement("a");
    back.textContent = "All desks";
    back.href = home;
    nav.querySelector(".desk-wrap")?.prepend(back);
    const tabs =
      local.navigationItems ??
      local.tabs.map((tab) => ({
        key: tab.id,
        label: tab.title,
        url: tab.file,
      }));
    local.navigationItems = [
      { key: "collection", label: "All desks", url: home },
      ...tabs,
    ];
  } else {
    const cards = [...document.querySelectorAll(".directory article")];
    const search = document.querySelector('input[type="search"]');
    search.parentElement.hidden = false;
    search.addEventListener("input", () => {
      const terms = search.value.toLowerCase().trim().split(/\s+/);
      let count = 0;
      for (const card of cards) {
        const heading =
          card.querySelector("h2")?.textContent ?? card.textContent;
        const matches = (text) =>
          terms.every((word) => text.toLowerCase().includes(word));
        for (const row of card.querySelectorAll("li")) {
          row.hidden = !matches(`${heading} ${row.textContent}`);
        }
        card.hidden =
          !matches(heading) && !card.querySelector("li:not([hidden])");
        if (!card.hidden) count++;
      }
      document.querySelector("output").textContent =
        count === 1 ? "1 result" : `${count} results`;
    });
    const items = [...nav.querySelectorAll("a")].map(page);
    for (const link of nav.querySelectorAll("a")) {
      if (link.href === location.href.split(/[?#]/)[0])
        link.setAttribute("aria-current", "page");
    }
    const desks = cards
      .filter((card) => card.querySelector("h2 a"))
      .map((card) => ({
        ...page(card.querySelector("h2 a")),
        key: card.querySelector("small")?.textContent,
        items: [...card.querySelectorAll("li a")]
          .filter((a) => a.href !== card.querySelector("h2 a").href)
          .map(page),
      }));
    window.PragmaDesk?.mountDesk(
      {
        name: nav.querySelector("strong").textContent,
        tabs: [],
        presentation: "ids",
        navigationItems: [...items, ...desks],
      },
      base.href,
    );
  }

  // Local desk.js mounts its menu on DOMContentLoaded. Keep its tree state local.
  document.addEventListener("DOMContentLoaded", () => {
    const crumbs = document.querySelector("[data-breadcrumbs]");
    if (!crumbs) return;
    if (local) {
      const trail = document.createElement("div");
      crumbs.replaceWith(trail);
      const back = document.createElement("a");
      back.href = home;
      back.textContent = "All desks";
      crumbs.style.display = "inline";
      trail.append(back, " / ", local.name, " / ", crumbs);
    }
    for (const control of document.querySelectorAll("select[data-desk-pref]")) {
      const key = base.href + control.dataset.deskPref;
      try {
        const value = localStorage.getItem(key);
        if ([...control.options].some((o) => o.value === value)) {
          control.value = value;
          control.dispatchEvent(new Event("change"));
        }
      } catch {}
      control.addEventListener("change", () => {
        try {
          localStorage.setItem(key, control.value);
        } catch {}
      });
    }
  });
})();
