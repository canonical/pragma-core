// Scaffolded by @canonical/summon-package v0.51.0

// The desk: its name and its tabs, in the order they are shown. To add, move or archive a tab, change this list
// and nothing else; every page draws its line of tabs from it when it opens. Keep the value between `window.desk =`
// and the closing `};` plain JSON, so tools and agents can read it as data.
window.desk = {
  "name": "PR triage",
  "tabs": [
    {
      "id": "info",
      "title": "Info",
      "file": "index.html",
      "kind": "desk"
    },
    {
      "id": "progress",
      "title": "Progress",
      "file": "progress.html",
      "kind": "product"
    },
    {
      "id": "graph",
      "title": "Graph",
      "file": "graph.html",
      "kind": "product"
    },
    {
      "id": "topics",
      "title": "Topics",
      "file": "topics.html",
      "kind": "product"
    },
    {
      "id": "reviews",
      "title": "Reviews",
      "file": "reviews.html",
      "kind": "product"
    },
    {
      "id": "sample",
      "title": "Sample",
      "file": "sample.html",
      "kind": "product"
    }
  ],
  "archive": []
};

// Draws the line of tabs into the page's <nav data-desk-nav>, with the theme switch at its end: system, light or
// dark, remembered for every page of the desk. Links are made relative to this file, so a page in archive/ links
// back correctly. A page opened without this file still reads, without its tabs.
(() => {
  const desk = window.desk;
  const nav = document.querySelector("[data-desk-nav]");
  if (!nav) return;
  const here = document.currentScript?.src ?? location.href;
  const page = location.href.split(/[?#]/)[0];
  const element = (name, attributes, text) => {
    const made = document.createElement(name);
    for (const [key, value] of Object.entries(attributes)) {
      made.setAttribute(key, value);
    }
    if (text !== undefined) made.textContent = text;
    return made;
  };
  const wrap = element("div", { class: "desk-wrap" });
  wrap.append(element("b", {}, desk.name));
  for (const tab of desk.tabs) {
    const href = new URL(tab.file, here).href;
    const link = element("a", { href }, tab.title);
    if (href === page) link.setAttribute("aria-current", "page");
    wrap.append(link);
  }
  const themes = element("fieldset", {
    class: "desk-theme",
    "aria-label": "Theme"
  });
  for (const [value, label] of [
    ["", "System"],
    ["light", "Light"],
    ["dark", "Dark"]
  ]) {
    themes.append(
      element("button", { type: "button", "data-desk-theme": value }, label)
    );
  }
  wrap.append(themes);
  nav.replaceChildren(wrap);

  const root = document.documentElement;
  const key = `desk-theme:${desk.name}`;
  const buttons = themes.querySelectorAll("button");
  const show = (theme) => {
    if (theme) root.dataset.theme = theme;
    else delete root.dataset.theme;
    for (const button of buttons) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.deskTheme === theme)
      );
    }
  };
  let theme = "";
  try {
    theme = localStorage.getItem(key) ?? "";
  } catch {}
  show(theme);
  for (const button of buttons) {
    button.addEventListener("click", () => {
      show(button.dataset.deskTheme);
      try {
        localStorage.setItem(key, button.dataset.deskTheme);
      } catch {}
    });
  }
})();
