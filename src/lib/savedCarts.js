// Shopping lists the customer started but hasn't ordered yet, kept on this
// phone (one list per customer account). Each one can be continued or
// deleted; ordering it removes it (the order then shows in the history).

const KEY_PREFIX = "hokada-carts:";
const MAX_CARTS = 10;
const KEEP_FOR_MS = 30 * 24 * 60 * 60 * 1000;
const CHANGED_EVENT = "hokada:carts-changed";

function keyFor(ownerId) {
  return `${KEY_PREFIX}${ownerId}`;
}

export function loadCarts(ownerId) {
  if (!ownerId) return [];
  try {
    const list = JSON.parse(localStorage.getItem(keyFor(ownerId)) || "[]");
    const fresh = Date.now() - KEEP_FOR_MS;
    return (Array.isArray(list) ? list : [])
      .filter((cart) => cart?.id && cart.errand && Date.parse(cart.updatedAt) > fresh)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  } catch {
    return [];
  }
}

function store(ownerId, carts) {
  try {
    localStorage.setItem(keyFor(ownerId), JSON.stringify(carts.slice(0, MAX_CARTS)));
  } catch {
    // Storage full or blocked: carts just aren't kept.
  }
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

export function saveCart(ownerId, cart) {
  if (!ownerId || !cart?.id) return;
  const others = loadCarts(ownerId).filter((entry) => entry.id !== cart.id);
  store(ownerId, [{ ...cart, updatedAt: new Date().toISOString() }, ...others]);
}

export function removeCart(ownerId, cartId) {
  if (!ownerId || !cartId) return;
  const carts = loadCarts(ownerId);
  if (!carts.some((entry) => entry.id === cartId)) return;
  store(ownerId, carts.filter((entry) => entry.id !== cartId));
}

export function newCartId() {
  return globalThis.crypto?.randomUUID?.() || `cart-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function onCartsChanged(listener) {
  window.addEventListener(CHANGED_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
