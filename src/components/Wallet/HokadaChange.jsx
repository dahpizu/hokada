import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { customerApiRequest } from "../../lib/customerApi";

function formatNaira(kobo) {
  return `₦${(Number(kobo || 0) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
}

function useHokadaChange() {
  const [wallet, setWallet] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    customerApiRequest("/api/wallet")
      .then((data) => active && setWallet(data))
      .catch((loadError) => active && setError(loadError.message));
    return () => {
      active = false;
    };
  }, []);

  return { wallet, error };
}

// Small balance badge for the home page; hidden while the balance is zero.
export function HokadaChangeBadge({ onOpen }) {
  const { wallet } = useHokadaChange();
  if (!wallet?.balanceKobo) return null;

  return (
    <button type="button" className="hokada-change-badge" onClick={onOpen}>
      <Wallet size={17} />
      Hokada Change <strong>{formatNaira(wallet.balanceKobo)}</strong>
    </button>
  );
}

// Balance and recent history, shown on the profile page.
export function HokadaChangeCard() {
  const { wallet, error } = useHokadaChange();
  const history = visibleHistory(wallet?.transactions);

  return (
    <section className="hokada-change-card">
      <div className="hokada-change-head">
        <span className="hokada-change-icon">
          <Wallet size={22} />
        </span>
        <div>
          <span className="eyebrow">HOKADA CHANGE</span>
          <strong className="hokada-change-balance">
            {wallet ? formatNaira(wallet.balanceKobo) : error ? "—" : "…"}
          </strong>
        </div>
      </div>

      <p className="hokada-change-help">
        Change from your shopping and refunds are saved here. Use it to pay for any order.
      </p>

      {error && <p className="live-price-hint live-price-error">{error}</p>}

      {history.length > 0 && (
        <ul className="hokada-change-history">
          {history.map((entry) => (
            <li key={entry.id}>
              <span>
                {describeEntry(entry)}
                <small>
                  {new Date(entry.created_at).toLocaleString("en-NG", {
                    day: "numeric",
                    month: "short",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </small>
              </span>
              <strong className={entry.amount_kobo > 0 ? "credit" : "debit"}>
                {entry.amount_kobo > 0 ? "+" : "−"}
                {formatNaira(Math.abs(entry.amount_kobo))}
              </strong>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Plain-words labels, so a payment and its refund read as one story.
function describeEntry(entry) {
  const order = entry.delivery_id ? ` #${String(entry.delivery_id).slice(0, 8).toUpperCase()}` : "";
  if (entry.kind === "payment") return `Used to pay for order${order}`;
  if (entry.kind === "refund") return `Given back: order${order} was cancelled`;
  if (entry.kind === "errand_change") return `Change from shopping order${order}`;
  return entry.description;
}

// Change used on an order that was then cancelled comes straight back. That
// pair nets to zero, so it is left out of the history instead of looking
// like money moved.
function visibleHistory(transactions = []) {
  const net = new Map();
  for (const entry of transactions) {
    if (!entry.delivery_id || !["payment", "refund"].includes(entry.kind)) continue;
    const item = net.get(entry.delivery_id) || { sum: 0, payment: false, refund: false };
    item.sum += Number(entry.amount_kobo) || 0;
    item[entry.kind] = true;
    net.set(entry.delivery_id, item);
  }
  return transactions.filter((entry) => {
    if (!["payment", "refund"].includes(entry.kind)) return true;
    const item = net.get(entry.delivery_id);
    return !(item && item.payment && item.refund && item.sum === 0);
  });
}
