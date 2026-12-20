import { useCallback, useEffect, useState } from "react";
import { Bike, Copy, Gift, Share2, Users } from "lucide-react";
import { riderApiRequest } from "../../lib/riderApi";

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

const APP_LINK = "https://dahpizu.github.io/hokada/app/";
const RIDER_LINK = "https://dahpizu.github.io/hokada/rider/";

async function shareText(text) {
  if (navigator.share) {
    try {
      await navigator.share({ title: "HOKADA", text });
      return;
    } catch {
      // Closed the share sheet, or not allowed: fall back to WhatsApp.
    }
  }
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
}

/*
 * A rider's own invite code and their Rider Change. Inviting a rider (once
 * they're approved) or a customer (once their first order is delivered) adds
 * money to Rider Change. A withdrawal waits for HOKADA to approve and pay it.
 * Riders who aren't approved yet can add the code of the rider who invited them.
 */
export default function RiderInvite() {
  const [info, setInfo] = useState(null);
  const [copied, setCopied] = useState(false);
  const [code, setCode] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState({ text: "", error: false });

  const load = useCallback(async () => {
    try {
      setInfo(await riderApiRequest("/api/rider/referral"));
    } catch {
      setInfo(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (!info) return null;

  async function addInviteCode(event) {
    event.preventDefault();
    setBusy(true);
    setNote({ text: "", error: false });
    try {
      await riderApiRequest("/api/rider/referral/use", { method: "POST", body: JSON.stringify({ code }) });
      setNote({ text: "Thanks! We've noted who invited you.", error: false });
      setCode("");
      await load();
    } catch (error) {
      setNote({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
  }

  async function withdraw(event) {
    event.preventDefault();
    setBusy(true);
    setNote({ text: "", error: false });
    try {
      await riderApiRequest("/api/rider/bonus/withdraw", {
        method: "POST",
        body: JSON.stringify({ amount: Number(amount || info.balance) }),
      });
      setNote({ text: "Sent to HOKADA. You'll get a message when it's paid.", error: false });
      setAmount("");
      await load();
    } catch (error) {
      setNote({ text: error.message, error: true });
    } finally {
      setBusy(false);
    }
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

  // Not approved yet: just the "who invited you" box.
  if (!info.approved) {
    if (info.usedInviteCode) return null;
    return (
      <section className="invite-card">
        <div className="invite-head">
          <span className="invite-icon">
            <Gift size={22} />
          </span>
          <div>
            <strong>Did a HOKADA rider invite you?</strong>
            <span>Add their invite code so they get thanked when you're approved.</span>
          </div>
        </div>
        <form className="invite-code-row" onSubmit={addInviteCode}>
          <input
            className="invite-code-input"
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase())}
            placeholder="Invite code"
            autoCapitalize="characters"
            autoComplete="off"
            maxLength={12}
            aria-label="Invite code"
          />
          <button type="submit" className="invite-share" disabled={busy || code.trim().length < 5}>
            {busy ? "Adding…" : "Add"}
          </button>
        </form>
        {note.text && <p className={note.error ? "invite-error" : "invite-stats"}>{note.text}</p>}
      </section>
    );
  }

  const riderMessage = `Ride with HOKADA and earn in Lagos. Sign up here and add my invite code ${info.code}: ${RIDER_LINK}`;
  const customerMessage =
    `Try HOKADA for deliveries and shopping in Lagos. Use my code ${info.code}` +
    (info.friendDiscount > 0 ? ` to get ${formatNaira(info.friendDiscount)} off your first order` : "") +
    `: ${APP_LINK}`;
  const canWithdraw = info.balance >= info.minWithdrawal && !info.withdrawing;

  return (
    <section className="invite-card">
      <div className="invite-head">
        <span className="invite-icon">
          <Gift size={22} />
        </span>
        <div>
          <strong>Invite & earn</strong>
          <span>
            {info.perRider > 0 && `Get ${formatNaira(info.perRider)} for each new rider you invite once they're approved. `}
            {info.perCustomer > 0 &&
              `Get ${formatNaira(info.perCustomer)} for each new customer once their first order is delivered.`}
          </span>
        </div>
      </div>

      <div className="invite-code-row">
        <code>{info.code}</code>
        <button type="button" onClick={copy} aria-label="Copy your code">
          <Copy size={16} />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <div className="invite-code-row">
        <button type="button" className="invite-share invite-wide" onClick={() => shareText(riderMessage)}>
          <Bike size={16} />
          Invite a rider
        </button>
        <button type="button" className="invite-share invite-wide" onClick={() => shareText(customerMessage)}>
          <Users size={16} />
          Invite a customer
        </button>
      </div>

      {(info.ridersJoined > 0 || info.customersJoined > 0 || info.waiting > 0) && (
        <p className="invite-stats">
          {info.ridersJoined > 0 && `${info.ridersJoined} ${info.ridersJoined === 1 ? "rider" : "riders"} joined. `}
          {info.customersJoined > 0 &&
            `${info.customersJoined} ${info.customersJoined === 1 ? "customer" : "customers"} joined. `}
          {info.waiting > 0 && `${info.waiting} still on the way.`}
        </p>
      )}

      <div className="rider-change-box">
        <div>
          <span>Rider Change</span>
          <strong>{formatNaira(info.balance)}</strong>
        </div>
        {info.withdrawing > 0 ? (
          <p className="invite-stats">
            {formatNaira(info.withdrawing)} is waiting for HOKADA to approve and pay it to your bank.
          </p>
        ) : !info.bankReady ? (
          <p className="invite-stats">Add your bank account above to withdraw.</p>
        ) : info.balance >= info.minWithdrawal ? (
          <form className="invite-code-row" onSubmit={withdraw}>
            <input
              className="invite-code-input"
              type="number"
              inputMode="numeric"
              min={info.minWithdrawal}
              max={info.balance}
              step="1"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder={String(info.balance)}
              aria-label="Amount to withdraw"
            />
            <button type="submit" className="invite-share" disabled={busy || !canWithdraw}>
              {busy ? "Sending…" : "Withdraw"}
            </button>
          </form>
        ) : (
          <p className="invite-stats">You can withdraw from {formatNaira(info.minWithdrawal)}.</p>
        )}
      </div>
      {note.text && <p className={note.error ? "invite-error" : "invite-stats"}>{note.text}</p>}
    </section>
  );
}
