// How a payment splits between Hokada Change and card (same rule as the server).
export function walletSplit(wallet, amountNaira) {
  const balance = Number(wallet?.balanceKobo || 0);
  const totalKobo = Math.round(Number(amountNaira || 0) * 100);
  let used = wallet?.use ? Math.min(balance, totalKobo) : 0;
  // Card payments must be at least ₦100, so the wallet leaves that much.
  if (used < totalKobo && totalKobo - used < 10000) used = Math.max(0, totalKobo - 10000);
  return { usedNaira: used / 100, cardNaira: (totalKobo - used) / 100 };
}
