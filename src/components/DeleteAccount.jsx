import { useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";

// "Delete my account": required by the App Store and Play Store. Works for
// customers and riders (pass that app's API helper).
export default function DeleteAccount({ apiRequest, isRider = false, onDeleted }) {
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState({ loading: false, blockedReason: null, error: "" });
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  async function openPanel() {
    setOpen(true);
    setTyped("");
    setError("");
    setCheck({ loading: true, blockedReason: null, error: "" });
    try {
      const { blockedReason } = await apiRequest("/api/account/deletion-check");
      setCheck({ loading: false, blockedReason, error: "" });
    } catch (checkError) {
      setCheck({ loading: false, blockedReason: null, error: checkError.message || "Could not check your account." });
    }
  }

  async function deleteAccount() {
    setDeleting(true);
    setError("");
    try {
      await apiRequest("/api/account/delete", { method: "POST", body: JSON.stringify({ confirm: "DELETE" }) });
      await onDeleted();
    } catch (deleteError) {
      setError(deleteError.message || "Could not delete your account.");
      setDeleting(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="delete-account-link" onClick={openPanel}>
        <Trash2 size={16} /> Delete my account
      </button>
    );
  }

  return (
    <section className="delete-account" aria-live="polite">
      <div className="delete-account-head">
        <AlertTriangle size={20} />
        <strong>Delete your HOKADA account?</strong>
      </div>

      {check.loading ? (
        <p>Checking your account…</p>
      ) : check.error ? (
        <p className="delete-account-error">{check.error}</p>
      ) : check.blockedReason ? (
        <p className="delete-account-error">{check.blockedReason}</p>
      ) : (
        <>
          <p>This can't be undone. You'll be signed out and won't be able to log in again with this account.</p>
          <ul>
            <li>Your profile{isRider ? ", rider details, ratings" : ", saved details"} and notifications are deleted.</li>
            <li>Any Hokada Change under ₦500 is lost.</li>
            <li>Past orders are kept for HOKADA's records, without your name.</li>
            {isRider && <li>Your identity check is kept securely for 2 years, then deleted, as our privacy policy explains.</li>}
          </ul>
          <label>
            <span>
              Type <b>DELETE</b> to confirm
            </span>
            <input
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              autoCapitalize="characters"
              autoComplete="off"
              placeholder="DELETE"
            />
          </label>
          {error && <p className="delete-account-error">{error}</p>}
          <button
            type="button"
            className="delete-account-confirm"
            disabled={typed.trim() !== "DELETE" || deleting}
            onClick={deleteAccount}
          >
            {deleting ? "Deleting…" : "Permanently delete my account"}
          </button>
        </>
      )}

      <button type="button" className="delete-account-cancel" disabled={deleting} onClick={() => setOpen(false)}>
        Keep my account
      </button>
    </section>
  );
}
