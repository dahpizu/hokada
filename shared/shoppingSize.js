// Shopping size from the customer's list, so a big or heavy shop isn't sent
// to a rider who can't carry it. The customer may pick a bigger size, never a
// smaller one. Sizes: Small "A few items", Medium "Weekly shop", Large "Big stock-up".

export const SHOPPING_SIZES = ["Small", "Medium", "Large"];

export const SHOPPING_SIZE_TEXT = {
  Small: { label: "A few items", hint: "About 1–2 bags" },
  Medium: { label: "Weekly shop", hint: "About 3–5 bags" },
  Large: { label: "Big stock-up", hint: "6+ bags or heavy items · motorcycle only" },
};

const MEDIUM_FROM_ITEMS = 9;
const LARGE_FROM_ITEMS = 26;
const MEDIUM_FROM_KG = 8;
const LARGE_FROM_KG = 20;
const HEAVY_ITEM_KG = 10;
const BULKY = /\b(crate|carton|keg|jerry ?can|gas cylinder|bag of rice|sack)\b/i;

// Weight of one unit in kg (litres count as kg), from "5kg", "750ml", "1.5 L"…
export function unitKg(line) {
  const text = `${line?.size || ""} ${line?.name || ""}`.toLowerCase();
  const match = text.match(/(\d+(?:\.\d+)?)\s*(kg|kilo|g|grams?|l|litres?|liters?|ltr|cl|ml)\b/);
  if (!match) return 0;
  const amount = Number(match[1]);
  const unit = match[2];
  if (unit === "kg" || unit === "kilo" || unit.startsWith("l")) return amount;
  if (unit === "cl") return amount / 100;
  return amount / 1000; // g, grams, ml
}

// Bags the rider may need to buy at the till, by shopping size.
export const BAGS_FOR_SIZE = { Small: 2, Medium: 4, Large: 7 };

// { bags, amount } of bag money for a size at a price per bag.
export function bagMoney(size, pricePerBag) {
  const bags = BAGS_FOR_SIZE[size] ?? BAGS_FOR_SIZE.Small;
  const price = Math.max(0, Math.round(Number(pricePerBag) || 0));
  return { bags, amount: bags * price };
}

export function suggestedShoppingSize(lines) {
  let items = 0;
  let kg = 0;
  let heavy = false;
  for (const line of lines || []) {
    const quantity = Math.max(0, Number(line?.quantity) || 0);
    const each = unitKg(line);
    items += quantity;
    kg += each * quantity;
    if (each >= HEAVY_ITEM_KG || BULKY.test(`${line?.name || ""} ${line?.size || ""}`)) heavy = true;
  }
  if (heavy || items >= LARGE_FROM_ITEMS || kg >= LARGE_FROM_KG) return "Large";
  if (items >= MEDIUM_FROM_ITEMS || kg >= MEDIUM_FROM_KG) return "Medium";
  return "Small";
}

// The bigger of two sizes (unknown sizes count as Small).
export function biggerSize(a, b) {
  const rank = (size) => Math.max(0, SHOPPING_SIZES.indexOf(size));
  return SHOPPING_SIZES[Math.max(rank(a), rank(b))];
}
