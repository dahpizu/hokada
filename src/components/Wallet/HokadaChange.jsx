import { useEffect, useState } from "react";
import BankAccountFields from "../BankAccountFields";
import { Plus, Wallet } from "lucide-react";
import { customerApiRequest } from "../../lib/customerApi";

function formatNaira(kobo) {
  return `₦${(Number(kobo || 0) / 100).toLocaleString("en-NG", { maximumFractionDigits: 2 })}`;
}

function useHokadaChange() {
  const [wallet, setWallet] = useState(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    customerApiRequest("/api/wallet")
      .then((data) => active && setWallet(data))
      .catch((loadError) => active && setError(loadError.message));
    return () => {
      active = false;
    };
  }, [version]);

  return { wallet, error, reload: () => setVersion((value) => value + 1) };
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
  const { wallet, error, reload } = useHokadaChange();
  const history = visibleHistory(wallet?.transactions);
  // History stays closed until asked for, then opens a few at a time.
  const [shown, setShown] = useState(0);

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
        Change from your shopping, refunds and money you add are saved here. Use it to pay for any order, or
        withdraw it to your bank.
      </p>

      {wallet && <AddMoney bank={wallet.bank} onBankSaved={reload} />}
      {wallet && <Withdrawals wallet={wallet} onChanged={reload} />}

      {error && <p className="live-price-hint live-price-error">{error}</p>}

      {history.length > 0 && shown === 0 && (
        <button type="button" className="hokada-change-history-toggle" onClick={() => setShown(HISTORY_PAGE)}>
          View history ({history.length})
        </button>
      )}

      {history.length > 0 && shown > 0 && (
        <ul className="hokada-change-history">
          {history.slice(0, shown).map((entry) => (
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
      {shown > 0 && (
        <div className="hokada-change-history-more">
          {shown < history.length && (
            <button type="button" className="hokada-change-history-toggle" onClick={() => setShown((count) => count + HISTORY_PAGE)}>
              View more
            </button>
          )}
          <button type="button" className="hokada-change-history-toggle subtle" onClick={() => setShown(0)}>
            Hide history
          </button>
        </div>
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
  if (entry.kind === "card_refund") return `Refund: order${order} was cancelled`;
  if (entry.kind === "cancellation_fee") return `Cancellation fee for order${order} (paid to the rider)`;
  if (entry.kind === "withdrawal") return "Withdrawn to your bank";
  if (entry.kind === "topup") return "Money you added by bank transfer";
  if (entry.kind === "tip") return `Tip for your rider${order}`;
  if (entry.kind === "withdrawal_returned") return "Withdrawal not sent, money returned";
  return entry.description;
}

const HISTORY_PAGE = 5;

// HOKADA's own bookkeeping (e.g. clearing test money before launch) isn't
// the customer's money moving, so it isn't shown.
function isInternalEntry(entry) {
  return entry.kind === "adjustment" && /\btest\b/i.test(entry.description || "");
}

// Change used on an order that was then cancelled comes straight back. That
// pair nets to zero, so it is left out of the history instead of looking
// like money moved.
function visibleHistory(transactions = []) {
  transactions = transactions.filter((entry) => !isInternalEntry(entry));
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

const TOPUP_AMOUNTS = [2000, 5000, 10000, 20000];

// "Add money": a bank transfer through Paystack. It must come from an account
// in the customer's own name (and their saved account, if they have one), or
// it is sent straight back.
function AddMoney({ bank, onBankSaved }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Back from Paystack (Cancel, or the browser's back button): the page can
  // come back from the browser's cache still saying "Opening Paystack…".
  useEffect(() => {
    const reset = () => setBusy(false);
    const onShow = (event) => event.persisted && reset();
    const onVisible = () => document.visibilityState === "visible" && reset();
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  async function start(event) {
    event.preventDefault();
    const naira = Math.round(Number(amount));
    if (!Number.isInteger(naira) || naira < 500 || naira > 200000) {
      setError("Enter an amount from ₦500 to ₦200,000.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { authorizationUrl } = await customerApiRequest("/api/wallet/topup", {
        method: "POST",
        body: JSON.stringify({ amount: naira }),
      });
      window.location.assign(authorizationUrl);
    } catch (startError) {
      setError(startError.message);
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className="hokada-change-add" onClick={() => setOpen(true)}>
        <Plus size={17} /> Add money
      </button>
    );
  }

  // Money can only come from the customer's own saved bank account.
  if (!bank) {
    return (
      <div className="hokada-change-topup">
        <strong>Save your bank account first</strong>
        <p className="customer-bank-note">
          For your safety, you can only add money from your own bank account. Save it once and you’re set.
        </p>
        <CustomerBankAccount onSaved={onBankSaved} />
        <div className="hokada-change-topup-actions">
          <button type="button" className="secondary-button" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className="hokada-change-topup" onSubmit={start}>
      <strong>Add money to Hokada Change</strong>
      <div className="hokada-change-chips">
        {TOPUP_AMOUNTS.map((value) => (
          <button
            key={value}
            type="button"
            className={Number(amount) === value ? "active" : ""}
            onClick={() => setAmount(String(value))}
          >
            ₦{value.toLocaleString("en-NG")}
          </button>
        ))}
      </div>
      <label>
        <span>Amount (₦)</span>
        <input
          type="number"
          inputMode="numeric"
          min="500"
          max="200000"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="e.g. 5000"
        />
      </label>
      <p className="customer-bank-note">
        Pay from {bank.bankName} ····{String(bank.accountNumber).slice(-4)}. Up to ₦200,000 a day.
      </p>
      {error && <p className="live-price-hint live-price-error">{error}</p>}
      <div className="hokada-change-topup-actions">
        <button type="button" className="secondary-button" onClick={() => setOpen(false)} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className="primary-button" disabled={busy}>
          {busy ? "Opening Paystack…" : "Continue to pay"}
        </button>
      </div>
    </form>
  );
}

const WITHDRAWAL_STATUS = {
  requested: "On its way, usually within 1 working day",
  paid: "Sent to your bank",
  rejected: "Not sent, money returned",
};

// "Withdraw to my bank": the money leaves Hokada Change now and HOKADA sends
// it by bank transfer.
function Withdrawals({ wallet, onChanged }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ amount: "", bankCode: "", accountNumber: "", accountName: "", bankName: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ error: "", done: "" });
  const balanceNaira = Math.floor(Number(wallet.balanceKobo || 0) / 100);
  const withdrawals = wallet.withdrawals || [];
  const pending = withdrawals.find((entry) => entry.status === "requested");

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function start() {
    // Their saved bank account (Profile → Bank account) is filled in for them.
    const saved = wallet.bank;
    const last = withdrawals[0];
    setForm({
      amount: String(balanceNaira),
      bankCode: saved?.bankCode || "",
      accountNumber: saved?.accountNumber || last?.account_number || "",
      accountName: "",
      bankName: "",
    });
    setMessage({ error: "", done: "" });
    setOpen(true);
  }

  async function submit(event) {
    event.preventDefault();
    if (!form.accountName) {
      setMessage({ error: "Choose your bank and enter your account number so we can check it.", done: "" });
      return;
    }
    setBusy(true);
    setMessage({ error: "", done: "" });
    try {
      await customerApiRequest("/api/wallet/withdrawals", {
        method: "POST",
        body: JSON.stringify({
          amount: Number(String(form.amount).replace(/[₦,\s]/g, "")),
          bankCode: form.bankCode,
          accountNumber: form.accountNumber,
        }),
      });
      setOpen(false);
      setMessage({ error: "", done: "Request sent. HOKADA will transfer it to your bank, usually within 1 working day." });
      onChanged();
    } catch (submitError) {
      setMessage({ error: submitError.message, done: "" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hokada-withdraw">
      {!open && !pending && balanceNaira >= 500 && (
        <button type="button" className="secondary-button full-width" onClick={start}>
          Withdraw to my bank
        </button>
      )}

      {open && (
        <form className="hokada-withdraw-form" onSubmit={submit}>
          <label>
            Amount (₦)
            <input
              inputMode="numeric"
              value={form.amount}
              onChange={(event) => update("amount", event.target.value)}
              placeholder={`Up to ${balanceNaira.toLocaleString("en-NG")}`}
              required
            />
          </label>
          <BankAccountFields
            value={form}
            onChange={(next) => setForm((current) => ({ ...current, ...next }))}
            apiRequest={customerApiRequest}
          />
          <div className="hokada-withdraw-actions">
            <button type="submit" className="primary-button" disabled={busy || !form.accountName}>
              {busy ? "Sending…" : "Send request"}
            </button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {message.error && <p className="live-price-hint live-price-error">{message.error}</p>}
      {message.done && <p className="live-price-hint">{message.done}</p>}

      {withdrawals.length > 0 && (
        <ul className="hokada-withdraw-list">
          {withdrawals.map((entry) => (
            <li key={entry.id} className={`is-${entry.status}`}>
              <span>
                {formatNaira(entry.amount_kobo)} to {entry.bank_name} ····{String(entry.account_number).slice(-4)}
                <small>
                  {WITHDRAWAL_STATUS[entry.status]}
                  {entry.status === "rejected" && entry.admin_note ? `: ${entry.admin_note}` : ""}
                </small>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Profile → Bank account: the customer's own account for Hokada Change
// withdrawals. The bank confirms the name; it must match their profile name.
export function CustomerBankAccount({ profileName, onSaved }) {
  const { wallet, error: loadError, reload } = useHokadaChange();
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ bankCode: "", accountNumber: "", accountName: "", bankName: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState({ error: "", done: "" });
  const bank = wallet?.bank;

  function startEditing() {
    setForm({ bankCode: "", accountNumber: "", accountName: "", bankName: "" });
    setMessage({ error: "", done: "" });
    setEditing(true);
  }

  async function save(event) {
    event.preventDefault();
    if (!form.accountName) {
      setMessage({ error: "Choose your bank and enter your account number so we can check it.", done: "" });
      return;
    }
    setBusy(true);
    setMessage({ error: "", done: "" });
    try {
      await customerApiRequest("/api/customer/bank-account", {
        method: "POST",
        body: JSON.stringify({ bankCode: form.bankCode, accountNumber: form.accountNumber }),
      });
      setEditing(false);
      setMessage({ error: "", done: "✓ Bank account saved. Withdrawals from Hokada Change go here." });
      reload();
      onSaved?.();
    } catch (saveError) {
      setMessage({ error: saveError.message, done: "" });
    } finally {
      setBusy(false);
    }
  }

  if (!wallet && !loadError) return <p className="customer-bank-note">Loading…</p>;

  return (
    <div className="customer-bank">
      {bank && !editing && (
        <div className="customer-bank-saved">
          <span className="customer-bank-check">✓</span>
          <div>
            <strong>{bank.accountName}</strong>
            <span>
              {bank.bankName} ····{String(bank.accountNumber).slice(-4)}
            </span>
            <small>Confirmed by the bank</small>
          </div>
        </div>
      )}
      {!bank && !editing && (
        <p className="customer-bank-note">
          Add your bank account to withdraw Hokada Change (refunds and shopping change). It must be in your own name
          {profileName ? <>: <strong>{profileName}</strong></> : ""}. Both your first name and surname must match the
          name the bank has for the account.
        </p>
      )}
      {editing ? (
        <form className="hokada-withdraw-form" onSubmit={save}>
          <BankAccountFields value={form} onChange={(next) => setForm((current) => ({ ...current, ...next }))} apiRequest={customerApiRequest} />
          {message.error && <p className="live-price-hint live-price-error">{message.error}</p>}
          <div className="hokada-withdraw-actions">
            <button type="submit" className="primary-button" disabled={busy || !form.accountName}>
              {busy ? "Saving…" : "Save bank account"}
            </button>
            <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button type="button" className="secondary-button full-width" onClick={startEditing}>
          {bank ? "Change bank account" : "Add bank account"}
        </button>
      )}
      {!editing && message.error && <p className="live-price-hint live-price-error">{message.error}</p>}
      {message.done && <p className="live-price-hint">{message.done}</p>}
      {loadError && <p className="live-price-hint live-price-error">{loadError}</p>}
    </div>
  );
}
