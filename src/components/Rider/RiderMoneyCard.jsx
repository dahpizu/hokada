import { useCallback, useEffect, useState } from "react";
import BankAccountFields from "../BankAccountFields";
import { ArrowDownToLine, Landmark, Wallet } from "lucide-react";
import { riderApiRequest } from "../../lib/riderApi";

function formatNaira(amount) {
  const value = Number(amount || 0);
  return `${value < 0 ? "-" : ""}₦${Math.abs(value).toLocaleString("en-NG")}`;
}

// The rider's earnings, the customers' grocery money they handle (kept apart),
// and the Withdraw button: earnings go to their bank any time, straight away.
const WITHDRAWAL_LABEL = {
  sending: "On its way",
  paid: "Sent ✓",
  failed: "Didn't go through · money back",
  review: "HOKADA is checking",
};

const WITHDRAWAL_DONE = {
  paid: (item) => `Sent! ${formatNaira(item.amount)} is on its way to your bank.`,
  sending: (item) => `${formatNaira(item.amount)} is on its way to your bank. It usually arrives in a few minutes.`,
  review: (item) => `HOKADA is checking your ${formatNaira(item.amount)} withdrawal and will send it soon.`,
  failed: (item) => `${formatNaira(item.amount)} didn't go through, so it's back in your earnings. Try again in a little while.`,
};

export default function RiderMoneyCard({ refreshKey, onBankSaved }) {
  const [money, setMoney] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ bankCode: "", accountNumber: "", accountName: "", bankName: "" });
  const [saving, setSaving] = useState(false);
  const [amount, setAmount] = useState("");
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawNote, setWithdrawNote] = useState({ text: "", error: false });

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
    setForm({ bankCode: "", accountNumber: money?.bank?.accountNumber || "", accountName: "", bankName: "" });
    setEditing(true);
  }

  async function saveBank(event) {
    event.preventDefault();
    if (!form.accountName) {
      setError("Choose your bank and enter your account number so we can check it.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await riderApiRequest("/api/rider/bank-details", {
        method: "POST",
        body: JSON.stringify({ bankCode: form.bankCode, accountNumber: form.accountNumber }),
      });
      setMoney((previous) => ({ ...previous, bank: result.bank }));
      setEditing(false);
      onBankSaved?.();
    } catch (saveError) {
      setError(saveError.message);
    } finally {
      setSaving(false);
    }
  }

  async function withdraw(event) {
    event.preventDefault();
    const value = Number(amount || Math.floor(available));
    setWithdrawing(true);
    setWithdrawNote({ text: "", error: false });
    try {
      const { withdrawal } = await riderApiRequest("/api/rider/withdraw", {
        method: "POST",
        body: JSON.stringify({ amount: value }),
      });
      setAmount("");
      setWithdrawNote({ text: WITHDRAWAL_DONE[withdrawal.status]?.(withdrawal) || "Done.", error: withdrawal.status === "failed" });
      await load();
    } catch (withdrawError) {
      setWithdrawNote({ text: withdrawError.message, error: true });
    } finally {
      setWithdrawing(false);
    }
  }

  if (!money && !error) return null;
  const balance = money?.balance;
  const available = Math.max(0, Math.floor(balance?.netToPay || 0));
  const minimum = money?.minWithdrawal || 500;
  const onItsWay = (money?.withdrawals || []).some((item) => item.status === "sending" || item.status === "review");
  const bankReady = Boolean(money?.bank?.checked);

  return (
    <section className="rider-money-card">
      <div className="rider-money-header">
        <Wallet size={20} />
        <div>
          <span className="rider-eyebrow">MY MONEY</span>
          <h3>Withdraw any time</h3>
        </div>
      </div>

      {error && !editing && <p className="rider-money-error">{error}</p>}

      {balance && (
        <form className="rider-withdraw" onSubmit={withdraw}>
          <span>Ready to withdraw</span>
          <strong>{formatNaira(available)}</strong>
          {!bankReady ? (
            <p className="rider-withdraw-help">Add your bank account below, then withdraw straight to it.</p>
          ) : onItsWay ? (
            <p className="rider-withdraw-help">Your last withdrawal is on its way. You can withdraw again when it arrives.</p>
          ) : available < minimum ? (
            <p className="rider-withdraw-help">You can withdraw once you have {formatNaira(minimum)} or more.</p>
          ) : (
            <>
              <label className="rider-withdraw-amount">
                <span>Amount (₦)</span>
                <input
                  inputMode="numeric"
                  value={amount}
                  placeholder={String(available)}
                  onChange={(event) => setAmount(event.target.value.replace(/\D/g, "").slice(0, 7))}
                  aria-label="Amount to withdraw in naira"
                />
              </label>
              <button type="submit" className="rider-withdraw-button" disabled={withdrawing}>
                <ArrowDownToLine size={18} />
                {withdrawing ? "Sending…" : `Withdraw ${formatNaira(Number(amount || available))}`}
              </button>
              <small className="rider-withdraw-help">
                To {money.bank.bankName} · {money.bank.accountNumber}. Free: HOKADA pays the bank charge.
              </small>
            </>
          )}
          {withdrawNote.text && (
            <p className={withdrawNote.error ? "rider-money-error" : "rider-withdraw-ok"} role="status">
              {withdrawNote.text}
            </p>
          )}
          {money.withdrawals?.length > 0 && (
            <ul className="rider-withdraw-list">
              {money.withdrawals.slice(0, 5).map((item) => (
                <li key={item.id} className={`is-${item.status}`}>
                  <span>
                    {formatNaira(item.amount)} · {new Date(item.createdAt).toLocaleDateString("en-NG", { day: "numeric", month: "short" })}
                  </span>
                  <em>{WITHDRAWAL_LABEL[item.status]}</em>
                </li>
              ))}
            </ul>
          )}
        </form>
      )}

      {balance && (
        <>
          {/* 1. The rider's own money */}
          <div className="money-block earnings">
            <div className="money-block-head">
              <span className="money-block-icon">💰</span>
              <div>
                <strong>Your earnings</strong>
                <small>Your money from jobs</small>
              </div>
            </div>
            <div className="money-block-big">
              <span>Not yet paid to you</span>
              <strong>{formatNaira(balance.owedEarnings)}</strong>
            </div>
            <dl className="rider-money-lines">
              <div>
                <dt>From delivery jobs</dt>
                <dd>{formatNaira(balance.earnedDeliveries)}</dd>
              </div>
              <div>
                <dt>From shopping jobs (your fee)</dt>
                <dd>{formatNaira(balance.earnedShopping)}</dd>
              </div>
              {balance.tips > 0 && (
                <div>
                  <dt>Tips from customers 🎉</dt>
                  <dd>{formatNaira(balance.tips)}</dd>
                </div>
              )}
              <div className="money-line-total">
                <dt>Total earned</dt>
                <dd>{formatNaira(balance.earned)}</dd>
              </div>
              <div>
                <dt>Already paid or withdrawn</dt>
                <dd>{formatNaira(balance.paidOut)}</dd>
              </div>
            </dl>
          </div>

          {/* 2. Customers' grocery money the rider handled: never their earnings */}
          {(balance.grocerySent > 0 || balance.floatInUse > 0 || balance.groceryHeld !== 0) && (
            <div className="money-block shopping">
              <div className="money-block-head">
                <span className="money-block-icon">🛒</span>
                <div>
                  <strong>Shopping money</strong>
                  <small>Customers’ money for buying groceries. Not part of your earnings.</small>
                </div>
              </div>
              <dl className="rider-money-lines">
                {balance.grocerySent > 0 && (
                  <div>
                    <dt>Given to you for groceries</dt>
                    <dd>{formatNaira(balance.grocerySent)}</dd>
                  </div>
                )}
                {balance.grocerySent > 0 && (
                  <div>
                    <dt>Spent on groceries</dt>
                    <dd>{formatNaira(balance.grocerySpent)}</dd>
                  </div>
                )}
                {balance.groceryReturned > 0 && (
                  <div>
                    <dt>You sent back to HOKADA</dt>
                    <dd>{formatNaira(balance.groceryReturned)}</dd>
                  </div>
                )}
                {balance.groceryReimbursed > 0 && (
                  <div>
                    <dt>HOKADA paid you back</dt>
                    <dd>{formatNaira(balance.groceryReimbursed)}</dd>
                  </div>
                )}
                {balance.floatInUse > 0 && (
                  <div>
                    <dt>For the shopping you’re doing now</dt>
                    <dd>{formatNaira(balance.floatInUse)}</dd>
                  </div>
                )}
              </dl>
              <div className={`money-block-big ${balance.groceryHeld > 0 ? "owe" : ""}`}>
                <span>
                  {balance.groceryHeld > 0
                    ? "Left with you (HOKADA’s money)"
                    : balance.groceryHeld < 0
                      ? "You paid extra; HOKADA owes you"
                      : "Shopping money"}
                </span>
                <strong>{balance.groceryHeld === 0 ? "All settled ✓" : formatNaira(Math.abs(balance.groceryHeld))}</strong>
              </div>
            </div>
          )}

          {/* 3. How the two meet on payday */}
          <div className="money-block payout">
            <div className="money-block-head">
              <span className="money-block-icon">📅</span>
              <div>
                <strong>What you can withdraw</strong>
                <small>How we work it out</small>
              </div>
            </div>
            <dl className="rider-money-lines">
              <div>
                <dt>Your earnings not yet paid</dt>
                <dd>{formatNaira(balance.owedEarnings)}</dd>
              </div>
              {balance.groceryHeld > 0 && (
                <div>
                  <dt>Minus shopping money left with you</dt>
                  <dd>− {formatNaira(balance.groceryHeld)}</dd>
                </div>
              )}
              {balance.groceryHeld < 0 && (
                <div>
                  <dt>Plus groceries you paid for</dt>
                  <dd>+ {formatNaira(-balance.groceryHeld)}</dd>
                </div>
              )}
              <div className="money-line-total">
                <dt>{balance.netToPay >= 0 ? "Ready to withdraw" : "You owe HOKADA"}</dt>
                <dd>{formatNaira(Math.abs(balance.netToPay))}</dd>
              </div>
            </dl>
          </div>
        </>
      )}

      {editing ? (
        <form className="rider-bank-form" onSubmit={saveBank}>
          <BankAccountFields value={form} onChange={setForm} apiRequest={riderApiRequest} />
          {error && (
            <p className="rider-money-error" role="alert">
              {error}
            </p>
          )}
          <div className="rider-bank-actions">
            <button type="button" className="rider-secondary-button" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" className="rider-primary-button" disabled={saving || !form.accountName}>
              {saving ? "Saving…" : "Save bank details"}
            </button>
          </div>
        </form>
      ) : money?.bank && !money.bank.checked ? (
        <button type="button" className="rider-bank-missing" onClick={startEditing}>
          <Landmark size={18} />
          Confirm {money.bank.bankName} · {money.bank.accountNumber} with your bank to get paid and get shopping jobs
        </button>
      ) : money?.bank ? (
        <button type="button" className="rider-bank-row" onClick={startEditing}>
          <Landmark size={18} />
          <span>
            <strong>{money.bank.bankName} · {money.bank.accountNumber}</strong>
            ✓ {money.bank.accountName}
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
