// Past addresses that fit what the user has typed so far: ones that start
// with it first (e.g. "22" → "22 Adeola Street…"), then ones containing it.
export function matchAddresses(addresses, typed, limit = 4) {
  const query = String(typed || "").trim().replace(/\s+/g, " ").toLowerCase();
  if (!query) return [];
  const seen = new Set();
  const starts = [];
  const contains = [];
  for (const address of addresses) {
    const text = String(address || "").trim();
    const lower = text.replace(/\s+/g, " ").toLowerCase();
    if (!text || seen.has(lower) || lower === query) continue;
    seen.add(lower);
    if (lower.startsWith(query)) starts.push(text);
    else if (lower.includes(query)) contains.push(text);
  }
  return [...starts, ...contains].slice(0, limit);
}

// Addresses typed into plain boxes (rider forms), kept on this device.
const KEY = "hokada.typed-addresses.v1";
const MAX = 10;

export function typedAddresses() {
  try {
    const list = JSON.parse(window.localStorage.getItem(KEY));
    return Array.isArray(list) ? list.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export function rememberTypedAddresses(...addresses) {
  const fresh = addresses.map((item) => String(item || "").trim().replace(/\s+/g, " ")).filter((item) => item.length >= 6);
  if (!fresh.length) return;
  const lower = new Set(fresh.map((item) => item.toLowerCase()));
  const next = [...fresh, ...typedAddresses().filter((item) => !lower.has(item.toLowerCase()))].slice(0, MAX);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode: nothing to remember.
  }
}
