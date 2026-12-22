import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Megaphone, X } from "lucide-react";

const STORAGE_KEY = "hokada-dismissed-announcements";

function dismissedIds() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch {
    return [];
  }
}

// Messages from HOKADA (promos, notices). Each can be closed once.
export default function AnnouncementBanner({ audience, apiRequest }) {
  const [items, setItems] = useState([]);

  useEffect(() => {
    let active = true;
    apiRequest(`/api/announcements?for=${audience}`)
      .then(({ announcements }) => {
        if (!active) return;
        const hidden = new Set(dismissedIds());
        setItems((announcements || []).filter((item) => !hidden.has(item.id)));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [audience, apiRequest]);

  function dismiss(id) {
    const next = [...new Set([...dismissedIds(), id])].slice(-50);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Private mode: it just comes back next time.
    }
    setItems((previous) => previous.filter((item) => item.id !== id));
  }

  if (items.length === 0) return null;
  const item = items[0];

  // A pop-up over the app (not part of the page), so the page layout never
  // moves. Closing it shows the next message, if there is one.
  return createPortal(
    <div className="announcement-pop-backdrop" onClick={() => dismiss(item.id)}>
      <section
        key={item.id}
        className="announcement-pop"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`announcement-${item.id}`}
        onClick={(event) => event.stopPropagation()}
      >
        <button type="button" className="announcement-close" onClick={() => dismiss(item.id)} aria-label="Close message">
          <X size={18} />
        </button>
        <span className="announcement-icon" aria-hidden="true">
          <Megaphone size={22} />
        </span>
        <small className="announcement-from">Message from HOKADA</small>
        <strong id={`announcement-${item.id}`}>{item.title}</strong>
        <p>{item.body}</p>
        <button type="button" className="announcement-ok" onClick={() => dismiss(item.id)}>
          {items.length > 1 ? "Next message" : "OK, got it"}
        </button>
      </section>
    </div>,
    document.body
  );
}
