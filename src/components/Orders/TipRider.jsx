import { useState } from "react";
import { Heart } from "lucide-react";
import { customerApiRequest } from "../../lib/customerApi";
import { formatNaira } from "./orderStatus";

const CHOICES = [200, 500, 1000];

/*
 * After delivery: thank the rider with a tip. 100% goes to the rider.
 * Paid from Hokada Change when there's enough, otherwise by card (Paystack).
 */
export default function TipRider({ delivery, walletBalanceKobo = 0, onTipped }) {
  const [amount, setAmount] = useState(500);
  const [custom, setCustom] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const tipStatus = delivery.tip_status;
  const tipAmount = Number(delivery.tip_amount || 0);
  if (tipStatus === "paid" || done) {
    return (
      <section className="tip-card tip-done">
        <Heart size={20} />
        <p>
          <strong>Thank you!</strong> Your {tipAmount > 0 ? `${formatNaira(tipAmount)} ` : ""}tip went to your rider.
        </p>
      </section>
    );
  }

  const chosen = custom ? Number(custom) : amount;
  const valid = Number.isInteger(chosen) && chosen >= 100 && chosen <= 20000;
  const fromWallet = walletBalanceKobo >= chosen * 100;

  async function send() {
    if (!valid || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await customerApiRequest(`/api/deliveries/${encodeURIComponent(delivery.id)}/tip`, {
        method: "POST",
        body: JSON.stringify({ amount: chosen, useWallet: fromWallet }),
      });
      if (result.authorizationUrl) {
        window.location.assign(result.authorizationUrl);
        return;
      }
      setDone(true);
      onTipped?.(chosen);
    } catch (tipError) {
      setError(tipError.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="tip-card">
      <div className="tip-head">
        <Heart size={20} />
        <div>
          <strong>Tip your rider</strong>
          <span>Say thanks. 100% goes to your rider.</span>
        </div>
      </div>
      <div className="tip-choices" role="radiogroup" aria-label="Tip amount">
        {CHOICES.map((value) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={!custom && amount === value}
            className={!custom && amount === value ? "selected" : ""}
            onClick={() => {
              setAmount(value);
              setCustom("");
            }}
          >
            {formatNaira(value)}
          </button>
        ))}
        <input
          value={custom}
          onChange={(event) => setCustom(event.target.value.replace(/\D/g, "").slice(0, 5))}
          inputMode="numeric"
          placeholder="Other"
          aria-label="Other amount in naira"
          className={custom ? "selected" : ""}
        />
      </div>
      {error && <p className="tip-error">{error}</p>}
      {custom && !valid && <p className="tip-error">Choose from ₦100 to ₦20,000.</p>}
      <button type="button" className="primary-button full-width" onClick={send} disabled={!valid || busy}>
        {busy
          ? fromWallet
            ? "Sending…"
            : "Opening secure checkout…"
          : `Tip ${formatNaira(chosen || 0)}${fromWallet ? " from Hokada Change" : " by card"}`}
      </button>
    </section>
  );
}
