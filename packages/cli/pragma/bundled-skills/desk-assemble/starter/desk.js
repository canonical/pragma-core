const desk = {
  "name": "Adoption tracker",
  "icon": "favicon.svg",
  "navigationItems": [
    {
      "key": "info",
      "label": "Info",
      "url": "index.html"
    },
    {
      "key": "journeys",
      "label": "Journeys",
      "url": "journeys.html"
    },
    {
      "key": "release-notes",
      "label": "Release notes",
      "url": "release-notes.html"
    }
  ]
};

const menu = document.getElementById("navigation");
menu.base = new URL(".", document.currentScript.src).href;
menu.storageKey = "navigation:" + menu.base;
menu.presentation = desk.presentation ?? "plain";
menu.items = desk.navigationItems;
