import { useState } from "react";
import { CheckCircle2, KeyRound } from "lucide-react";
import { riderApiRequest } from "../../lib/riderApi";

/*
 * At the drop-off: the receiver tells the rider their 4-digit delivery code.
 * The delivery only finishes with the right code. If the receiver can't find
 * it, the rider can send it to the customer's phone again.
 */
export default function RiderHandover({ deliveryId, label, busy, onConfirm }) {
  const [code, setCode] = useState("");
  const [note, setNote] = useState({ text: "", error: false });
  const [sending, setSending] = useState(false);

  async function sendCode() {
    setSending(true);
    setNote({ text: "", error: false });
    try {
      await riderApiRequest(`/api/rider/deliveries/${encodeURIComponent(deliveryId)}/send-code`, { method: "POST" });
      setNote({ text: "Sent. The customer got a notification with the code.", error: false });
    } catch (error) {
      setNote({ text: error.message, error: true });
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      className="rider-handover"
      onSubmit={(event) => {
        event.preventDefault();
        onConfirm(code);
      }}
    >
      <label htmlFor={`handover-${deliveryId}`}>
        <KeyRound size={16} /> Ask the receiver for their delivery code
      </label>
      <small className="rider-handover-paid">This order is paid in the app. Never ask the receiver for money.</small>
      <input
        id={`handover-${deliveryId}`}
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 4))}
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="• • • •"
        aria-label="4-digit delivery code"
      />
      <button type="submit" className="rider-pickup-button" disabled={busy || code.length !== 4}>
        <CheckCircle2 size={18} />
        {label}
      </button>
      <button type="button" className="rider-handover-resend" onClick={sendCode} disabled={sending}>
        {sending ? "Sending…" : "Receiver can't find the code? Send it to the customer"}
      </button>
      {note.text && <p className={note.error ? "rider-handover-error" : "rider-handover-note"}>{note.text}</p>}
    </form>
  );
}
