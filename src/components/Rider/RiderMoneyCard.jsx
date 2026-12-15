import { useCallback, useEffect, useState } from "react";
import { Landmark, Wallet } from "lucide-react";
import { riderApiRequest } from "../../lib/riderApi";

function formatNaira(amount) {
  const value = Number(amount || 0);
  return `${value < 0 ? "-" : ""}₦${Math.abs(value).toLocaleString("en-NG")}`;
}

// Earnings owed, grocery money held, and where HOKADA should send payouts.
export default function RiderMoneyCard({ refreshKey }) {
  const [money, setMoney] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ bankName: "", accountNumber: "", accountName: "" });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await riderApiRequest("/api/rider/money");
      setMoney(result);
      setError("");
    } catch (loadError) {
      setError(loadError.message);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  function startEditing() {
    setForm(money?.bank || { bankName: "", accountNumber: "", accountName: "" });
    setEditing(true);
  }

  async function saveBank(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const result = await riderApiRequest("/api/rider/bank-details", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setMoney((previous) => ({ ...previous, bank: result.bank }));
      setEditing(false);
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  if (!money && !error) return null;
  const balance = money?.balance;
  const update = (field) => (event) => setForm((previous) => ({ ...previous, [field]: event.target.value }));

  return (
    <section className="rider-money-card">
      <div className="rider-money-header">
        <Wallet size={20} />
        <div>
          <span className="rider-eyebrow">MY MONEY</span>
          <h3>Payouts every Monday</h3>
        </div>
      </div>

      {error && <p className="rider-money-error">{error}</p>}

      {balance && (
        <>
          <div className="rider-money-total">
            <span>{balance.netToPay >= 0 ? "HOKADA will pay you" : "You owe HOKADA"}</span>
            <strong>{formatNaira(Math.abs(balance.netToPay))}</strong>
          </div>
          <dl className="rider-money-lines">
            <div>
              <dt>Earnings not yet paid</dt>
              <dd>{formatNaira(balance.owedEarnings)}</dd>
            </div>
            {balance.groceryHeld !== 0 && (
              <div>
                <dt>{balance.groceryHeld > 0 ? "Unspent grocery money with you" : "Groceries you paid for yourself"}</dt>
                <dd>{balance.groceryHeld > 0 ? `− ${formatNaira(balance.groceryHeld)}` : `+ ${formatNaira(-balance.groceryHeld)}`}</dd>
              </div>
            )}
            {balance.floatInUse > 0 && (
              <div>
                <dt>Grocery money for your current shopping</dt>
                <dd>{formatNaira(balance.floatInUse)}</dd>
              </div>
            )}
            <div>
              <dt>Paid to you so far</dt>
              <dd>{formatNaira(balance.paidOut)}</dd>
            </div>
          </dl>
          <p className="rider-money-note">
            You keep 80% of every delivery fee. Unspent grocery money is taken off your payout, or you can send it
            back to HOKADA.
          </p>
        </>
      )}

      {editing ? (
        <form className="rider-bank-form" onSubmit={saveBank}>
          <label>
            Bank
            <input value={form.bankName} onChange={update("bankName")} placeholder="e.g. OPay, GTBank" maxLength={80} required />
          </label>
          <label>
            Account number
            <input
              value={form.accountNumber}
              onChange={update("accountNumber")}
              inputMode="numeric"
              pattern="[0-9]{10}"
              maxLength={10}
              placeholder="10 digits"
              required
            />
          </label>
          <label>
            Account name
            <input value={form.accountName} onChange={update("accountName")} placeholder="Name on the account" maxLength={120} required />
          </label>
          <div className="rider-bank-actions">
            <button type="button" className="rider-secondary-button" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" className="rider-primary-button" disabled={saving}>
              {saving ? "Saving…" : "Save bank details"}
            </button>
          </div>
        </form>
      ) : money?.bank ? (
        <button type="button" className="rider-bank-row" onClick={startEditing}>
          <Landmark size={18} />
          <span>
            <strong>{money.bank.bankName} · {money.bank.accountNumber}</strong>
            {money.bank.accountName}
          </span>
          <em>Change</em>
        </button>
      ) : (
        <button type="button" className="rider-bank-missing" onClick={startEditing}>
          <Landmark size={18} />
          Add your bank account so HOKADA can pay you and send grocery money
        </button>
      )}
    </section>
  );
}
