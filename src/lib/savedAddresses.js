import { useSyncExternalStore } from "react";

// Addresses the customer has used, kept on this device per signed-in account:
//   current  the "Deliver to" address chosen on the home page
//   recent   the last few addresses picked anywhere (newest first)
const KEY = "hokada.addresses.v1";
const MAX_RECENT = 12;
const EVENT = "hokada:addresses";

let owner = "signed-out";
let cache = null;

function normalize(address) {
  return String(address || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function validEntry(entry) {
  const lat = Number(entry?.coords?.lat);
  const lng = Number(entry?.coords?.lng);
  const address = String(entry?.address || "").trim();
  if (address.length < 3 || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return { address, coords: { lat, lng } };
}

function readAll() {
  try {
    return JSON.parse(window.localStorage.getItem(KEY)) || {};
  } catch {
    return {};
  }
}

function read() {
  if (cache) return cache;
  const mine = readAll()[owner] || {};
  cache = {
    current: validEntry(mine.current),
    recent: Array.isArray(mine.recent) ? mine.recent.map(validEntry).filter(Boolean) : [],
    // Addresses the customer deleted: past orders don't bring them back.
    hidden: Array.isArray(mine.hidden) ? mine.hidden.filter((key) => typeof key === "string").slice(-100) : [],
  };
  return cache;
}

function write(next) {
  cache = next;
  try {
    const all = readAll();
    all[owner] = next;
    window.localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Private mode or full storage: keep it for this visit only.
  }
  window.dispatchEvent(new Event(EVENT));
}

function withRecent(state, entry) {
  const key = normalize(entry.address);
  const others = state.recent.filter((item) => normalize(item.address) !== key);
  return {
    ...state,
    recent: [entry, ...others].slice(0, MAX_RECENT),
    // Using an address again brings it back.
    hidden: (state.hidden || []).filter((item) => item !== key),
  };
}

// Deleted from "My addresses": out of the suggestions and the Deliver to box.
export function forgetAddress(address) {
  const key = normalize(address);
  const state = read();
  write({
    current: state.current && normalize(state.current.address) === key ? null : state.current,
    recent: state.recent.filter((item) => normalize(item.address) !== key),
    hidden: [...(state.hidden || []).filter((item) => item !== key), key].slice(-100),
  });
}

export function setAddressOwner(userId) {
  const next = userId || "signed-out";
  if (next === owner) return;
  owner = next;
  cache = null;
  window.dispatchEvent(new Event(EVENT));
}

export function rememberAddress(entry) {
  const valid = validEntry(entry);
  if (!valid) return;
  write(withRecent(read(), valid));
}

export function setDeliverTo(entry) {
  const valid = validEntry(entry);
  if (!valid) return;
  write({ ...withRecent(read(), valid), current: valid });
}

// Fill the list from past orders (only adds addresses not already there).
export function seedAddressesFromOrders(orders = []) {
  let state = read();
  let changed = false;
  for (const order of orders) {
    for (const [address, lat, lng] of [
      [order.dropoff, order.dropoffLat, order.dropoffLng],
      [order.pickup, order.pickupLat, order.pickupLng],
    ]) {
      const entry = validEntry({ address, coords: { lat, lng } });
      if (!entry || state.recent.length >= MAX_RECENT) continue;
      if (state.recent.some((item) => normalize(item.address) === normalize(entry.address))) continue;
      if ((state.hidden || []).includes(normalize(entry.address))) continue;
      state = { ...state, recent: [...state.recent, entry] };
      changed = true;
    }
  }
  if (changed) write(state);
}

function subscribe(callback) {
  const onStorage = (event) => {
    if (event.key === KEY) {
      cache = null;
      callback();
    }
  };
  window.addEventListener(EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}

export function useSavedAddresses() {
  return useSyncExternalStore(subscribe, read, read);
}

export function getDeliverTo() {
  return read().current;
}
