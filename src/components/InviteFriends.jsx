import { useEffect, useState } from "react";
import { Copy, Gift, Share2 } from "lucide-react";
import { customerApiRequest } from "../lib/customerApi";

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

const APP_LINK = "https://dahpizu.github.io/hokada/app/";

/*
 * Refer a friend: the customer's own code. A friend gets money off their
 * first order; once it's delivered, the customer gets money off their next.
 */
export default function InviteFriends() {
  const [info, setInfo] = useState(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    customerApiRequest("/api/referral")
      .then((result) => active && setInfo(result))
      .catch(() => active && setInfo(false));
    return () => {
      active = false;
    };
  }, []);

  if (!info) return null;

  const message =
    `Try HOKADA for deliveries and shopping in Lagos. Use my code ${info.code}` +
    (info.friendAmount > 0 ? ` to get ${formatNaira(info.friendAmount)} off your first order` : "") +
    `: ${APP_LINK}`;

  async function share() {
    if (navigator.share) {
      try {
        await navigator.share({ title: "HOKADA", text: message });
        return;
      } catch {
        // Closed the share sheet, or not allowed: fall back to WhatsApp.
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(info.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="invite-card">
      <div className="invite-head">
        <span className="invite-icon">
          <Gift size={22} />
        </span>
        <div>
          <strong>Invite friends</strong>
          <span>
            {info.friendAmount > 0 ? `They get ${formatNaira(info.friendAmount)} off their first order. ` : ""}
            {info.rewardAmount > 0
              ? `You get ${formatNaira(info.rewardAmount)} off your next order when it’s delivered.`
              : "Share HOKADA with friends."}
          </span>
        </div>
      </div>
      <div className="invite-code-row">
        <code>{info.code}</code>
        <button type="button" onClick={copy} aria-label="Copy your code">
          <Copy size={16} />
          {copied ? "Copied" : "Copy"}
        </button>
        <button type="button" className="invite-share" onClick={share}>
          <Share2 size={16} />
          Share
        </button>
      </div>
      {(info.joined > 0 || info.waiting > 0 || info.credit > 0) && (
        <p className="invite-stats">
          {info.joined > 0 && `${info.joined} ${info.joined === 1 ? "friend" : "friends"} joined. `}
          {info.waiting > 0 && `${info.waiting} waiting for their first delivery. `}
          {info.credit > 0 && `${formatNaira(info.credit)} off your next order is ready.`}
        </p>
      )}
    </section>
  );
}
