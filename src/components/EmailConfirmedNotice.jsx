import { useState } from "react";
import { CheckCircle2, X } from "lucide-react";

// Read before Supabase signs in from the link and clears the address bar.
const openedFromSignupLink =
  typeof window !== "undefined" && /(^#|&)type=signup(&|$)/.test(window.location.hash);

const inInstalledApp =
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true);

// The confirmation link opened in the browser. If the person signed up in
// the app on their home screen, that app signs them in by itself.
export default function EmailConfirmedNotice() {
  const [open, setOpen] = useState(openedFromSignupLink && !inInstalledApp);
  if (!open) return null;
  return (
    <div className="email-confirmed-notice" role="status">
      <button type="button" className="email-confirmed-close" onClick={() => setOpen(false)} aria-label="Close">
        <X size={18} />
      </button>
      <CheckCircle2 size={40} className="email-confirmed-icon" />
      <h2>Email confirmed ✓</h2>
      <p>
        <strong>Signed up in the HOKADA app on your home screen?</strong> Go back to it now. It signs you in by itself.
      </p>
      <p className="email-confirmed-or">No app on your home screen? Carry on here.</p>
      <button type="button" className="email-confirmed-continue" onClick={() => setOpen(false)}>
        Continue here
      </button>
    </div>
  );
}
