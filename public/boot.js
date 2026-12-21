// Runs before the app: sends old links to the right app and picks the
// right icon/manifest. Kept as a file (not inline) so the page's security
// policy can block all inline scripts.
(() => {
  const path = window.location.pathname.replace(/^\/hokada/, "") || "/";
  const params = new URLSearchParams(window.location.search);
  // Opened from a Home Screen icon (older icons point at the root address).
  const installedApp =
    window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
  // Admin has its own address (/hokada/admin/) so it installs as its own
  // app; old ?app=admin links move there.
  if (params.get("app") === "admin" && !path.startsWith("/admin")) {
    window.location.replace("/hokada/admin/" + window.location.hash);
  } else if (
    (path === "/" || path === "/index.html") &&
    (window.location.search || window.location.hash || installedApp)
  ) {
    // The customer app lives at /hokada/app/ so each app installs on its
    // own. Old links (and sign-in links) move there, keeping their details.
    // The plain root address shows the Download front page instead.
    window.location.replace("/hokada/app/" + window.location.search + window.location.hash);
  }
  const isLanding =
    (path === "/" || path === "/index.html") && !window.location.search && !window.location.hash && !installedApp;
  const isAdmin = params.get("app") === "admin" || path.startsWith("/admin");
  const isRider = !isAdmin && (path.startsWith("/rider") || params.get("app") === "rider");
  if (isLanding) {
    document.title = "Download HOKADA";
    return;
  }
  const manifest = document.createElement("link");
  manifest.rel = "manifest";
  manifest.href = isAdmin
    ? "/hokada/admin.webmanifest"
    : isRider
      ? "/hokada/rider.webmanifest"
      : "/hokada/customer.webmanifest";
  document.head.appendChild(manifest);
  if (isAdmin) {
    document.querySelector('link[rel="apple-touch-icon"]').href =
      "/hokada/hokada-admin-icon-180.png";
    document.querySelector('link[rel="icon"]').href = "/hokada/hokada-admin-icon.svg";
    document.title = "HOKADA Admin";
  }
  // The root page's title is the front page's; app pages get their own.
  if (!isAdmin && !isRider) document.title = "HOKADA — Fast. Safe. Delivered.";
  if (isRider) {
    document.querySelector('link[rel="apple-touch-icon"]').href =
      "/hokada/hokada-rider-icon-180.png";
    document.querySelector('link[rel="icon"]').href = "/hokada/hokada-rider-icon.svg";
    document.title = "HOKADA Rider";
  }
})();
