// While shopping, the rider marks every line of the list:
//   found      bought as listed
//   not_found  not in the shop; the customer chooses "similar" or "skip"
//   replaced   the rider bought something similar (replacement says what)
export const ITEM_STATUSES = Object.freeze(["found", "not_found", "replaced"]);
export const CUSTOMER_CHOICES = Object.freeze(["similar", "skip"]);
export const MAX_REPLACEMENT_LENGTH = 80;

export function lineLabel(line) {
  const size = line?.size ? ` (${line.size})` : "";
  return `${line?.quantity ?? 1}× ${line?.name ?? "item"}${size}`;
}

export function hasItemList(delivery) {
  const items = delivery?.errand_items ?? delivery?.errandItems;
  return Array.isArray(items) && items.length > 0;
}

// How many lines the rider still has to mark. Lists typed as free text
// (no structured items) have nothing to mark.
export function itemsLeftToCheck(delivery) {
  if (!hasItemList(delivery)) return 0;
  const items = delivery.errand_items ?? delivery.errandItems;
  return items.filter((line) => !ITEM_STATUSES.includes(line?.shopStatus)).length;
}

// Validates a rider's mark for one line and returns the updated line.
export function markLine(line, status, replacement) {
  if (status === null) {
    const { shopStatus: _s, replacement: _r, customerChoice: _c, ...rest } = line;
    return { ok: true, line: rest };
  }
  if (!ITEM_STATUSES.includes(status)) return { ok: false, error: "Choose found, not found or replaced." };

  const next = { ...line, shopStatus: status };
  delete next.replacement;
  if (status === "replaced") {
    const text = typeof replacement === "string" ? replacement.trim().replace(/\s+/g, " ") : "";
    if (text.length < 2 || text.length > MAX_REPLACEMENT_LENGTH) {
      return { ok: false, error: "Say what you bought instead (2–80 characters)." };
    }
    next.replacement = text;
  }
  // The customer's choice only applies while the item is missing or replaced.
  if (status === "found") delete next.customerChoice;
  return { ok: true, line: next };
}

// True when the rider has marked every line "not found": nothing was bought,
// so the errand can be closed at the store with a full refund.
export function nothingFound(delivery) {
  if (!hasItemList(delivery)) return false;
  const items = delivery.errand_items ?? delivery.errandItems;
  return items.every((line) => line?.shopStatus === "not_found");
}
