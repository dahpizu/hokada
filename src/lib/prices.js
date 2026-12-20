import { useSyncExternalStore } from "react";
import { setRates } from "../../shared/pricing.js";

// The apps show HOKADA's current prices (set in Admin). The server always
// prices orders itself; this only keeps what people see up to date.
const API_URL = (import.meta.env.VITE_PAYMENT_API_URL || "http://localhost:4242").replace(/\/+$/, "");
const EVENT = "hokada:prices";
let version = 0;

export async function loadPrices() {
  try {
    const response = await fetch(`${API_URL}/api/prices`);
    if (!response.ok) return;
    const { rates } = await response.json();
    applyPrices(rates);
  } catch {
    // Keep the built-in prices.
  }
}

export function applyPrices(rates) {
  setRates(rates);
  version += 1;
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(callback) {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}

// Re-render when new prices arrive.
export function usePricesVersion() {
  return useSyncExternalStore(subscribe, () => version, () => version);
}
