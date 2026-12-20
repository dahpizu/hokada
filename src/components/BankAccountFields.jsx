import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";

const API_URL = (import.meta.env.VITE_PAYMENT_API_URL || "http://localhost:4242").replace(/\/+$/, "");
let banksPromise = null;

function loadBanks() {
  banksPromise ||= fetch(`${API_URL}/api/banks`)
    .then((response) => response.json())
    .then((data) => {
      if (!Array.isArray(data.banks)) throw new Error(data.error || "Could not load banks.");
      return data;
    })
    .catch((error) => {
      banksPromise = null;
      throw error;
    });
  return banksPromise;
}

/*
 * Bank + account number. As soon as both are filled in, the bank tells us the
 * real name on the account (through Paystack) and we show it. Nobody types an
 * account name. value: { bankCode, accountNumber, accountName, bankName }.
 */
export default function BankAccountFields({ value, onChange, apiRequest }) {
  const [banks, setBanks] = useState({ list: [], popular: [] });
  const [bankError, setBankError] = useState("");
  const [checking, setChecking] = useState(false);
  const [lookupError, setLookupError] = useState("");
  const lastLookup = useRef("");

  useEffect(() => {
    let active = true;
    loadBanks()
      .then((data) => active && setBanks({ list: data.banks, popular: data.popular || [] }))
      .catch((error) => active && setBankError(error.message));
    return () => {
      active = false;
    };
  }, []);

  const { bankCode = "", accountNumber = "" } = value;
  useEffect(() => {
    const key = `${bankCode}:${accountNumber}`;
    if (!bankCode || accountNumber.length !== 10 || lastLookup.current === key) return undefined;
    lastLookup.current = key;
    let active = true;
    setChecking(true);
    setLookupError("");
    apiRequest("/api/bank/resolve", { method: "POST", body: JSON.stringify({ bankCode, accountNumber }) })
      .then((result) => active && onChange({ ...value, accountName: result.accountName, bankName: result.bankName }))
      .catch((error) => {
        if (!active) return;
        lastLookup.current = "";
        setLookupError(error.message);
      })
      .finally(() => active && setChecking(false));
    return () => {
      active = false;
    };
    // Only look up when the bank or number changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bankCode, accountNumber]);

  const set = (patch) => onChange({ ...value, ...patch, accountName: "" });
  const popular = banks.popular.map((code) => banks.list.find((bank) => bank.code === code)).filter(Boolean);

  return (
    <>
      <label>
        Bank
        <select className="bank-select" value={bankCode} onChange={(event) => set({ bankCode: event.target.value })} required>
          <option value="">{banks.list.length ? "Choose your bank" : "Loading banks…"}</option>
          {popular.length > 0 && (
            <optgroup label="Popular">
              {popular.map((bank) => (
                <option key={`p-${bank.code}`} value={bank.code}>
                  {bank.name}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="All banks">
            {banks.list.map((bank) => (
              <option key={bank.code} value={bank.code}>
                {bank.name}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      {bankError && <small className="bank-lookup error">{bankError}</small>}
      <label>
        Account number
        <input
          inputMode="numeric"
          maxLength={10}
          value={accountNumber}
          onChange={(event) => set({ accountNumber: event.target.value.replace(/\D/g, "").slice(0, 10) })}
          placeholder="10 digits"
          required
        />
      </label>
      {checking ? (
        <p className="bank-lookup checking">
          <Loader2 size={15} className="spin" /> Checking the account with your bank…
        </p>
      ) : value.accountName ? (
        <p className="bank-lookup ok">
          <CheckCircle2 size={16} />
          <span>
            <strong>{value.accountName}</strong>
            Name confirmed by the bank. It must be your own account.
          </span>
        </p>
      ) : lookupError ? (
        <p className="bank-lookup error">{lookupError}</p>
      ) : (
        <small className="account-own-name">We’ll check the name on the account with your bank. It must be your own account.</small>
      )}
    </>
  );
}
