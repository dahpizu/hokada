// Runs before the app: sends old links to the right app and picks the
// right icon/manifest. Kept as a file (not inline) so the page's security
// policy can block all inline scripts.
(() => {
  // Never shown inside another site's page (stops "clickjacking": a hidden
  // HOKADA page under fake buttons). GitHub Pages can't send the header for this.
  if (window.self !== window.top) {
    document.documentElement.style.display = "none";
    try {
      window.top.location.replace(window.location.href);
    } catch {
      // A sandboxed frame can't move the top page; it just stays blank.
    }
    return;
  }
  // Plain http on hokada.ng (before GitHub enforces HTTPS): move to https.
  if (window.location.protocol === "http:" && /(^|\.)hokada\.ng$/.test(window.location.hostname)) {
    window.location.replace("https://" + window.location.host + window.location.pathname + window.location.search + window.location.hash);
    return;
  }
  // Old-style addresses (…/hokada/rider/) on the new domain: drop "/hokada".
  if (window.location.hostname !== "dahpizu.github.io" && /^\/hokada(\/|$)/.test(window.location.pathname)) {
    window.location.replace(
      (window.location.pathname.replace(/^\/hokada/, "") || "/") + window.location.search + window.location.hash
    );
    return;
  }
  const path = window.location.pathname.replace(/^\/hokada/, "") || "/";
  const params = new URLSearchParams(window.location.search);
  // Links like hokada.ng/?from=tiktok still show the website.
  const onlyTracking = [...params.keys()].every((key) => key === "from" || key.startsWith("utm_"));
  // #riders, #faq… are sections of the front page, not app links.
  const sectionHash = /^#(top|how|deliver|safe|riders|faq)$/.test(window.location.hash);
  const appHash = Boolean(window.location.hash) && !sectionHash;
  // Opened from a Home Screen icon (older icons point at the root address).
  const installedApp =
    window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
  // Admin has its own address (/admin/) so it installs as its own
  // app; old ?app=admin links move there.
  if (params.get("app") === "admin" && !path.startsWith("/admin")) {
    window.location.replace("/admin/" + window.location.hash);
  } else if (/^\/app\/?$/.test(path) && sectionHash && !installedApp) {
    // Older links like hokada.ng/app/#riders belong on the front page.
    window.location.replace("/" + window.location.search + window.location.hash);
    return;
  } else if (
    (path === "/" || path === "/index.html") &&
    ((window.location.search && !onlyTracking) || appHash || installedApp)
  ) {
    // The customer app lives at /app/ so each app installs on its
    // own. Old links (and sign-in links) move there, keeping their details.
    // The plain root address shows the Download front page instead.
    window.location.replace("/app/" + window.location.search + window.location.hash);
  }
  const isLanding =
    (path === "/" || path === "/index.html") && onlyTracking && !appHash && !installedApp;
  const isAdmin = params.get("app") === "admin" || path.startsWith("/admin");
  const isRider = !isAdmin && (path.startsWith("/rider") || params.get("app") === "rider");
  if (isLanding) {
    // The website carries the customer app's manifest, so Android's
    // "Install HOKADA" box can open straight from the Download button.
    document.title = "HOKADA — Buy anything. We'll bring it.";
    const siteManifest = document.createElement("link");
    siteManifest.rel = "manifest";
    siteManifest.href = "/customer.webmanifest";
    document.head.appendChild(siteManifest);
    const homeName = document.createElement("meta");
    homeName.name = "apple-mobile-web-app-title";
    homeName.content = "HOKADA";
    document.head.appendChild(homeName);
    return;
  }
  const manifest = document.createElement("link");
  manifest.rel = "manifest";
  manifest.href = isAdmin
    ? "/admin.webmanifest"
    : isRider
      ? "/rider.webmanifest"
      : "/customer.webmanifest";
  document.head.appendChild(manifest);
  if (isAdmin) {
    document.querySelector('link[rel="apple-touch-icon"]').href =
      "/hokada-admin-icon-180.png";
    document.querySelector('link[rel="icon"]').href = "/hokada-admin-icon.svg";
    document.title = "HOKADA Admin";
  }
  // The root page's title is the front page's; app pages get their own.
  if (!isAdmin && !isRider) document.title = "HOKADA — Fast. Safe. Delivered.";
  if (isRider) {
    document.querySelector('link[rel="apple-touch-icon"]').href =
      "/hokada-rider-icon-180.png";
    document.querySelector('link[rel="icon"]').href = "/hokada-rider-icon.svg";
    document.title = "HOKADA Rider";
  }
})();
