import { Component } from "react";

// An update can replace the app's files while an old copy is still open; the
// old copy then can't load the screen it needs. Reload once to get the new one.
const RELOADED_KEY = "hokada-reloaded-for-update";

export function isOutdatedFileError(error) {
  return /dynamically imported module|Importing a module script failed|error loading dynamically|Failed to fetch dynamically|Unable to preload CSS|ChunkLoadError/i.test(
    String(error?.message || error || "")
  );
}

export function reloadOnceForUpdate() {
  try {
    const last = Number(sessionStorage.getItem(RELOADED_KEY) || 0);
    if (Date.now() - last < 60 * 1000) return false;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch {
    // Private mode: reload anyway.
  }
  window.location.reload();
  return true;
}

if (typeof window !== "undefined") {
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadOnceForUpdate()) event.preventDefault();
  });
}

// Instead of a blank white page: say something went wrong, offer a reload,
// and show the error so it can be reported.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error("Screen crashed:", error);
    if (isOutdatedFileError(error)) reloadOnceForUpdate();
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="crash-screen" role="alert">
        <img src={`${import.meta.env.BASE_URL}hokada-icon-192.png`} alt="" width="64" height="64" />
        <h1>Something went wrong</h1>
        <p>Tap Reload. If it keeps happening, send HOKADA a screenshot of this screen.</p>
        <button type="button" onClick={() => window.location.reload()}>
          Reload
        </button>
        <code>{String(error?.message || error).slice(0, 300)}</code>
      </div>
    );
  }
}
