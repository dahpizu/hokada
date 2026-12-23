// Nunito is bundled with the app (no request to Google before the page shows).
import "@fontsource/nunito/latin-400.css";
import "@fontsource/nunito/latin-500.css";
import "@fontsource/nunito/latin-600.css";
import "@fontsource/nunito/latin-700.css";
import "@fontsource/nunito/latin-800.css";
import "@fontsource/nunito/latin-900.css";
import { StrictMode, Suspense, lazy } from "react";
import HokadaLoader from "./components/HokadaLoader";
import SplashScreen from "./components/SplashScreen";
import EmailConfirmedNotice from "./components/EmailConfirmedNotice";
import { loadPrices } from "./lib/prices";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./App.css";
// Catch Android's install offer before the app code loads.
import "./lib/install";
import PullToRefresh from "./components/PullToRefresh";
import AppFooter from "./components/AppFooter";
import ErrorBoundary from "./components/ErrorBoundary";
import MovedNotice from "./components/MovedNotice";
import PermissionPrimer from "./components/PermissionPrimer";
import { registerWorker } from "./lib/serviceWorker";

// Every page opens at the top; don't let the browser restore an old
// scroll position on back, forward or reload.
if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";

loadPrices();

// The offline/update/notifications worker, after the page has loaded.
if (document.readyState === "complete") registerWorker();
else window.addEventListener("load", () => registerWorker(), { once: true });

const App = lazy(() => import("./App.jsx"));
const RiderApp = lazy(() => import("./components/Rider/RiderApp.jsx"));
const AdminApp = lazy(() => import("./components/Admin/AdminApp.jsx"));
const Landing = lazy(() => import("./components/Landing.jsx"));
const GetAppSheet = lazy(() => import("./components/GetAppSheet.jsx"));

const appBasePath = import.meta.env.BASE_URL.replace(/\/+$/, "");
const currentPath = window.location.pathname;
const path = currentPath.startsWith(`${appBasePath}/`)
  ? currentPath.slice(appBasePath.length) || "/"
  : currentPath || "/";
const params = new URLSearchParams(window.location.search);

const isRiderApp = path.startsWith("/rider") || params.get("app") === "rider";

// The admin page lives at /admin/ (a copy of index.html made by the build);
// old ?app=admin links still work. It works on GitHub Pages without
// server-side routes. The server checks every admin request.
const isAdminApp = params.get("app") === "admin" || path.startsWith("/admin");

const RootApp = isAdminApp ? AdminApp : isRiderApp ? RiderApp : App;

// The plain root address shows the Download front page. Links with details
// (sign-in, invites) are sent on to the app by boot.js before this runs.
const installedApp =
  window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
const onlyTracking = [...params.keys()].every((key) => key === "from" || key.startsWith("utm_"));
// #riders, #faq… are sections of the front page, not app links.
const sectionHash = /^#(top|how|deliver|safe|riders|faq)$/.test(window.location.hash);
const isLanding =
  (path === "/" || path === "/index.html") && onlyTracking && (!window.location.hash || sectionHash) && !installedApp;

if (isLanding) {
  createRoot(document.getElementById("root")).render(
    <StrictMode>
      <Suspense fallback={<HokadaLoader full />}>
        <MovedNotice />
        <Landing />
        <AppFooter />
      </Suspense>
    </StrictMode>
  );
} else createRoot(document.getElementById("root")).render(
  <StrictMode>
    <PullToRefresh />
    <SplashScreen />
    <MovedNotice />
    <EmailConfirmedNotice />
    <ErrorBoundary>
      <Suspense fallback={<HokadaLoader full />}>
        <RootApp />
        {!isAdminApp && <PermissionPrimer rider={isRiderApp} />}
        {!isAdminApp && <GetAppSheet app={isRiderApp ? "rider" : "customer"} />}
        <AppFooter />
      </Suspense>
    </ErrorBoundary>
  </StrictMode>
);
