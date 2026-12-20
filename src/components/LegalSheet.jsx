import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";

const PAGES = {
  terms: { title: "Terms of Service", file: "terms.html" },
  privacy: { title: "Privacy Policy", file: "privacy.html" },
};

/*
 * Terms / Privacy shown inside the app with a Close button, so opening them
 * never takes the user out of the (installed) app.
 */
export function LegalSheet({ page, onClose }) {
  const info = PAGES[page];
  useEffect(() => {
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);
  if (!info) return null;
  return createPortal(
    <div className="legal-sheet" role="dialog" aria-modal="true" aria-label={info.title}>
      <div className="legal-sheet-top">
        <strong>{info.title}</strong>
        <button type="button" onClick={onClose} aria-label="Close">
          <X size={18} /> Close
        </button>
      </div>
      <iframe src={`${import.meta.env.BASE_URL}${info.file}`} title={info.title} />
    </div>,
    document.body
  );
}

// A link-looking button that opens a LegalSheet.
export function LegalLink({ page, className, children }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`legal-link ${className || ""}`} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && <LegalSheet page={page} onClose={() => setOpen(false)} />}
    </>
  );
}
