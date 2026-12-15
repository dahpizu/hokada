// "Use Hokada Change" switch shown above every Pay button when the customer
// has money in their wallet. The server decides the real split.
function naira(kobo) {
  return `₦${Math.round(kobo / 100).toLocaleString("en-NG")}`;
}

export default function WalletPayToggle({ wallet, amountNaira }) {
  const balance = Number(wallet?.balanceKobo || 0);
  if (!wallet || balance <= 0) return null;

  const totalKobo = Math.round(Number(amountNaira || 0) * 100);
  let used = Math.min(balance, totalKobo);
  // Card payments must be at least ₦100, so the wallet leaves that much.
  if (used < totalKobo && totalKobo - used < 10000) used = Math.max(0, totalKobo - 10000);
  const rest = totalKobo - used;

  return (
    <label className={`wallet-pay-toggle ${wallet.use ? "on" : ""}`}>
      <input type="checkbox" checked={wallet.use} onChange={(event) => wallet.setUse(event.target.checked)} />
      <span>
        <strong>Use Hokada Change ({naira(balance)})</strong>
        {wallet.use && totalKobo > 0 && (
          <small>
            {rest === 0
              ? `Covers it all. Nothing to pay by card.`
              : used > 0
                ? `${naira(used)} from Change, ${naira(rest)} by card.`
                : "Your Change is too small for this payment."}
          </small>
        )}
      </span>
    </label>
  );
}
