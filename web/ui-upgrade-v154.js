/* BINO SIGNAL V154 — Fixed Dark Theme */
(function () {
  try {
    localStorage.removeItem("bino_v154_theme");
  } catch (e) {}
  document.documentElement.removeAttribute("data-v154-theme");
  document.documentElement.dataset.theme = "dark";
})();
