// Precedent -- overridable API base URL, for the Docker/local-deployment
// story to be genuinely true end-to-end, not just at the backend layer.
//
// Problem this fixes: every page's JS previously hardcoded
// `const apiBase = "https://precedent-demo-api.onrender.com"` -- so a
// syndicate running the real Dockerfile locally (see api-backend's
// README.md "Offline / air-gapped deployment" section, and
// docker-compose.yml) would still have this public static site silently
// call the public internet-hosted Render demo instead of their own local
// container, no matter how air-gapped their backend was. That would make
// "zero data leaves your perimeter" false in practice even with the real
// Dockerfile/OFFLINE_MODE work already done.
//
// Resolution order, checked once per page load:
//   1. ?api=http://localhost:8000 in the URL (persisted to localStorage
//      so it isn't needed on every link clicked around the site)
//   2. a prior localStorage override from (1)
//   3. the public Render demo URL, unchanged default behavior for
//      everyone who never touches this
//
// No page needs to know which of the three applies -- each one just
// reads window.PRECEDENT_API_BASE instead of a hardcoded string.
(function () {
  const DEFAULT_API_BASE = "https://precedent-demo-api.onrender.com";
  const STORAGE_KEY = "precedent:apiBaseOverride";
  let apiBase = DEFAULT_API_BASE;
  try {
    const params = new URLSearchParams(window.location.search);
    const fromQuery = params.get("api");
    if (fromQuery) {
      localStorage.setItem(STORAGE_KEY, fromQuery);
      apiBase = fromQuery;
    } else {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) apiBase = stored;
    }
  } catch (e) {
    // localStorage/URL access can throw in some embedded/privacy-mode
    // contexts -- fall back to the public default rather than break the
    // page over a convenience feature.
  }
  window.PRECEDENT_API_BASE = apiBase;
})();
