import { useEffect, useState } from "react";
import { Gift, Tag, X } from "lucide-react";
import { customerApiRequest } from "../lib/customerApi";

function formatNaira(amount) {
  return `₦${Number(amount || 0).toLocaleString("en-NG")}`;
}

/*
 * "Have a code?" at checkout: a promo code or a friend's invite code. With no
 * code, any reward credit the customer has is shown (and used) automatically.
 * The server checks everything again when the order is placed.
 *
 * value: { code, amount, label }  onChange: same shape.
 */
export default function DiscountCode({ feeNaira, value, onChange }) {
  const [open, setOpen] = useState(Boolean(value?.code));
  const [typed, setTyped] = useState(value?.code || "");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const code = value?.code || "";

  // Re-check when the price changes (or on arrival, for a reward credit).
  useEffect(() => {
    if (!feeNaira) return undefined;
    let active = true;
    customerApiRequest("/api/discount/check", {
      method: "POST",
      body: JSON.stringify({ code, feeNaira }),
    })
      .then((result) => {
        if (!active) return;
        onChange({ code, amount: Number(result.discount || 0), label: result.label || null });
      })
      .catch((checkError) => {
        if (!active) return;
        if (code) setError(checkError.message);
        onChange({ code: "", amount: 0, label: null });
      });
    return () => {
      active = false;
    };
    // onChange is a state setter from the page; re-run only for code/price.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, feeNaira]);

  async function apply(event) {
    event.preventDefault();
    const clean = typed.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!clean) return;
    setChecking(true);
    setError("");
    try {
      const result = await customerApiRequest("/api/discount/check", {
        method: "POST",
        body: JSON.stringify({ code: clean, feeNaira }),
      });
      onChange({ code: clean, amount: Number(result.discount || 0), label: result.label || null });
    } catch (checkError) {
      setError(checkError.message);
    } finally {
      setChecking(false);
    }
  }

  function remove() {
    setTyped("");
    setError("");
    onChange({ code: "", amount: 0, label: null });
  }

  if (code && value?.amount > 0) {
    return (
      <div className="discount-applied">
        <Tag size={16} />
        <span>
          <strong>{value.label}</strong> · {formatNaira(value.amount)} off
        </span>
        <button type="button" onClick={remove} aria-label="Remove code">
          <X size={16} />
        </button>
      </div>
    );
  }

  return (
    <div className="discount-code">
      {!code && value?.amount > 0 && (
        <p className="discount-credit">
          <Gift size={16} />
          <span>
            <strong>{value.label || "Reward"}</strong> · {formatNaira(value.amount)} off this order
          </span>
        </p>
      )}
      {open ? (
        <form className="discount-form" onSubmit={apply}>
          <input
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value.toUpperCase().slice(0, 20));
              setError("");
            }}
            placeholder="Promo or friend's code"
            autoCapitalize="characters"
            autoComplete="off"
            aria-label="Promo or friend's code"
          />
          <button type="submit" disabled={checking || !typed.trim()}>
            {checking ? "Checking…" : "Apply"}
          </button>
        </form>
      ) : (
        <button type="button" className="discount-open" onClick={() => setOpen(true)}>
          <Tag size={15} />
          Have a promo or friend’s code?
        </button>
      )}
      {error && <p className="discount-error">{error}</p>}
    </div>
  );
}
