const menu = document.getElementById("navigation");
menu.base = new URL(".", document.currentScript.src).href;
menu.storageKey = "navigation:" + menu.base;
menu.presentation = desk.presentation ?? "plain";
menu.items = desk.navigationItems;
