import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Bell, ChevronRight, X } from "lucide-react";

const REFRESH_MS = 60 * 1000;

function timeAgo(value) {
  const seconds = Math.max(0, (Date.now() - Date.parse(value)) / 1000);
  if (seconds < 60) return "Just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  if (seconds < 7 * 86400) return `${Math.floor(seconds / 86400)} d ago`;
  return new Date(value).toLocaleDateString("en-NG", { day: "numeric", month: "short" });
}

// Opens what a notification is about, in this app if it belongs here.
function openLink(url) {
  if (!url) return;
  const target = new URL(url, window.location.origin);
  if (target.origin === window.location.origin && target.pathname === window.location.pathname) {
    if (window.location.hash !== target.hash) {
      window.location.hash = target.hash;
    } else {
      // Already there: tell the app to show it again.
      window.dispatchEvent(new HashChangeEvent("hashchange"));
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
    return;
  }
  window.location.assign(target.href);
}

// The bell: everything HOKADA has told this person lately, newest first,
// with a dot for what they haven't seen. Tapping one opens what it's about.
export default function NotificationBell({ apiRequest, path, storageKey }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const seenKey = `hokada-bell-seen:${storageKey}`;
  const [seenAt, setSeenAt] = useState(() => {
    try {
      return localStorage.getItem(seenKey) || "";
    } catch {
      return "";
    }
  });

  const load = useCallback(async () => {
    try {
      const { notifications } = await apiRequest(path);
      setItems(notifications || []);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "Could not load notifications.");
    }
  }, [apiRequest, path]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const unread = (items || []).filter((item) => !seenAt || item.created_at > seenAt).length;

  function markSeen() {
    const newest = items?.[0]?.created_at;
    if (!newest) return;
    setSeenAt(newest);
    try {
      localStorage.setItem(seenKey, newest);
    } catch {
      // The dot just comes back next time.
    }
  }

  function close() {
    setOpen(false);
    markSeen();
  }

  return (
    <>
      <button
        type="button"
        className="notification-bell"
        aria-label={unread ? `Notifications, ${unread} new` : "Notifications"}
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        <Bell size={19} />
        {unread > 0 && <span className="notification-bell-dot">{unread > 9 ? "9+" : unread}</span>}
      </button>

      {open &&
        createPortal(
          <div className="notification-sheet-backdrop" onClick={close}>
            <section
              className="notification-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Notifications"
              onClick={(event) => event.stopPropagation()}
            >
              <header>
                <h2>Notifications</h2>
                <button type="button" className="notification-sheet-close" onClick={close} aria-label="Close">
                  <X size={18} />
                </button>
              </header>

              {error && <p className="notification-sheet-note">{error}</p>}
              {!error && items === null && <p className="notification-sheet-note">Loading…</p>}
              {items?.length === 0 && (
                <p className="notification-sheet-note">
                  Nothing yet. Updates about your orders and messages from HOKADA will show here.
                </p>
              )}

              <ul>
                {(items || []).map((item) => {
                  const isNew = !seenAt || item.created_at > seenAt;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={`notification-row${isNew ? " is-new" : ""}`}
                        onClick={() => {
                          close();
                          openLink(item.url);
                        }}
                      >
                        <span className="notification-row-text">
                          <strong>{item.title}</strong>
                          {item.body && <span>{item.body}</span>}
                          <small>{timeAgo(item.created_at)}</small>
                        </span>
                        {item.url && <ChevronRight size={18} aria-hidden="true" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>,
          document.body
        )}
    </>
  );
}
