/* BINO SIGNAL V154 — Instant Theme Switcher */
(function () {
  var STORAGE_KEY = "bino_v154_theme";
  var MODES = ["auto", "light", "dark"];
  var LABELS = {
    auto: "✦ Mavzu: Oltin",
    light: "☀️ Mavzu: Yorug'",
    dark: "🌙 Mavzu: Tungi"
  };

  function applyTheme(mode) {
    var root = document.documentElement;
    if (mode === "dark" || mode === "light") {
      root.setAttribute("data-v154-theme", mode);
    } else {
      root.removeAttribute("data-v154-theme");
    }
  }

  var saved = "auto";
  try {
    saved = localStorage.getItem(STORAGE_KEY) || "auto";
  } catch (e) {}
  applyTheme(saved);

  function mountSwitcher() {
    if (!document.body || document.querySelector(".v154-theme-fab")) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "v154-theme-fab";
    btn.setAttribute("aria-label", "Interfeys mavzusini almashtirish");

    var current = saved;
    btn.textContent = LABELS[current] || LABELS.auto;

    btn.addEventListener("click", function () {
      var next = MODES[(MODES.indexOf(current) + 1) % MODES.length];
      current = next;
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch (e) {}
      applyTheme(next);
      btn.textContent = LABELS[next];
    });

    document.body.appendChild(btn);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mountSwitcher);
  } else {
    mountSwitcher();
  }
})();
