// Shared top nav, injected identically on every Precedent page except the homepage
// (which keeps its own full marketing header). One source of truth so the product
// never feels like 50 disconnected one-off tools -- every page has the same way
// back into the three flagship surfaces, no dead ends.
//
// Usage: <div id="precedent-nav"></div><script src="../shared/nav.js" data-base="../"></script>
// data-base is the relative path back to the site root from wherever the page lives.
(function () {
  var scriptEl = document.currentScript;
  var base = (scriptEl && scriptEl.getAttribute("data-base")) || "../";
  var mount = document.getElementById("precedent-nav");
  if (!mount) return;

  var path = window.location.pathname.replace(/\/index\.html$/, "/");
  function isCurrent(href) {
    // href is relative (e.g. "../explore/"); resolve against current location to compare folders
    try {
      var resolved = new URL(href, window.location.href).pathname.replace(/\/index\.html$/, "/");
      return resolved === path;
    } catch (e) {
      return false;
    }
  }

  var links = [
    { href: base + "explore/", label: "All tools" },
    { href: base + "portfolio-accumulation/", label: "Accumulation Engine" },
    { href: base + "ontology-explorer/", label: "Ontology Explorer" },
    { href: base + "consensus-explorer/", label: "Consensus Explorer" },
  ];

  var linksHtml = links
    .map(function (l) {
      var current = isCurrent(l.href);
      return (
        '<a href="' + l.href + '"' + (current ? ' aria-current="page" class="nav-current"' : "") + ">" +
        l.label +
        "</a>"
      );
    })
    .join("");

  mount.outerHTML =
    '<nav class="top">' +
    '<a href="' + base + '" class="brand">Precedent</a>' +
    '<div class="nav-links">' +
    linksHtml +
    '<button class="theme-toggle" id="theme-toggle" title="Toggle dark mode" aria-label="Toggle dark mode">&#127769;</button>' +
    "</div>" +
    "</nav>";

  // Self-contained fallback styling for .nav-links/.theme-toggle/.nav-current, since
  // some host pages (methodology, security, and every single-tool page) never defined
  // those classes themselves -- their nav used to be just a bare brand link.
  var style = document.createElement("style");
  style.textContent =
    "nav.top{flex-wrap:wrap;row-gap:10px;}" +
    "nav.top .brand{text-decoration:none;color:var(--ink,inherit);}" +
    ".nav-links{display:flex;gap:18px;align-items:center;flex-wrap:wrap;row-gap:8px;}" +
    ".nav-links a{font-size:13px;font-weight:600;color:var(--ink-muted);text-decoration:none;white-space:nowrap;}" +
    ".nav-links a:hover{color:var(--ink);}" +
    ".nav-links a.nav-current{color:var(--ink);}" +
    ".theme-toggle{width:32px;height:32px;border-radius:50%;border:1px solid rgba(14,17,22,0.14);" +
    "background:var(--card-bg);color:var(--ink);font-size:14px;display:flex;align-items:center;" +
    "justify-content:center;cursor:pointer;flex-shrink:0;}" +
    "@media (max-width:680px){.nav-links{gap:12px;}}";
  document.head.appendChild(style);

  // Wire the toggle ourselves -- several host pages (methodology, security, most of
  // the single-tool pages) never had a theme toggle at all before this nav existed.
  // Idempotent: a page that already wires its own #theme-toggle click handler later
  // in its body simply overwrites this one, so nothing double-fires either way.
  var btn = document.getElementById("theme-toggle");
  if (btn) {
    var apply = function (dark) {
      document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
      btn.innerHTML = dark ? "&#9728;&#65039;" : "&#127769;";
    };
    var isDark = document.documentElement.getAttribute("data-theme") === "dark";
    apply(isDark);
    btn.onclick = function () {
      isDark = !isDark;
      apply(isDark);
      try {
        localStorage.setItem("precedent:theme", isDark ? "dark" : "light");
      } catch (e) {}
    };
  }
})();
