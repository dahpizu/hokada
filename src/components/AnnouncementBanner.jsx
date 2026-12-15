import { useEffect, useState } from "react";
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

  return (
    <div className="announcements">
      {items.map((item) => (
        <section key={item.id} className="announcement-card">
          <span className="announcement-icon" aria-hidden="true">
            <Megaphone size={18} />
          </span>
          <div>
            <strong>{item.title}</strong>
            <p>{item.body}</p>
          </div>
          <button type="button" className="announcement-close" onClick={() => dismiss(item.id)} aria-label="Close message">
            <X size={16} />
          </button>
        </section>
      ))}
    </div>
  );
}
