import { useEffect, useState } from "react";
import { KeyRound, Share2 } from "lucide-react";
import { customerApiRequest } from "../../lib/customerApi";

const WAITING = ["awaiting_payment", "searching", "pending"];

/*
 * The delivery code (the receiver gives it to the rider at the door) and a
 * link the customer can send the receiver to follow the delivery live.
 */
export default function HandoverCard({ deliveryId, status, recipientName }) {
  const [info, setInfo] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!deliveryId || status === "cancelled") return undefined;
    let active = true;
    customerApiRequest(`/api/deliveries/${encodeURIComponent(deliveryId)}/handover`)
      .then((result) => active && setInfo(result))
      .catch(() => active && setInfo(null));
    return () => {
      active = false;
    };
  }, [deliveryId, status]);

  if (!info || status === "delivered" || (!info.code && !info.shareUrl)) return null;

  const message =
    `Track your HOKADA delivery live: ${info.shareUrl}` +
    (info.code ? `\nDelivery code: ${info.code} (give it to the rider when you get the package).` : "") +
    (info.paid ? "\nThe delivery is already paid in the HOKADA app. Don't give the rider any money." : "");

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "HOKADA delivery", text: message });
        return;
      } catch (error) {
        // Closed the share menu on purpose: do nothing.
        if (error?.name === "AbortError") return;
        // Sharing failed: fall back to WhatsApp.
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener");
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(message);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="handover-card">
      {info.code && !WAITING.includes(status) && (
        <div className="handover-code">
          <span className="handover-code-icon" aria-hidden="true">
            <KeyRound size={20} />
          </span>
          <div>
            <span>Delivery code</span>
            <strong>{info.code}</strong>
            <small>
              Give this to the rider only when {recipientName ? `${recipientName} has` : "you have"} the package. The rider
              can't finish the delivery without it.
            </small>
          </div>
        </div>
      )}
      {info.shareUrl && (
        <div className="handover-share">
          <span>
            {info.code ? "Someone else receiving it? Send them the live tracking and the code." : "Let the receiver follow the delivery live."}
          </span>
          <div>
            <button type="button" className="handover-share-button" onClick={share}>
              <Share2 size={16} /> Share tracking
            </button>
            <button type="button" className="handover-copy-button" onClick={copyLink}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
