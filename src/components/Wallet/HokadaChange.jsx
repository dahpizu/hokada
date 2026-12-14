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
        When a rider spends less than you paid for your groceries, the change is saved here.
      </p>

      {error && <p className="live-price-hint live-price-error">{error}</p>}

      {wallet?.transactions?.length > 0 && (
        <ul className="hokada-change-history">
          {wallet.transactions.map((entry) => (
            <li key={entry.id}>
              <span>
                {entry.description}
                <small>{new Date(entry.created_at).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}</small>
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
