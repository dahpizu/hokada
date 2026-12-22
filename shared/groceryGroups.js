// The big sections of the price list, each holding its categories.
export const GROCERY_GROUPS = [
  { name: "Combos", emoji: "🍳", categories: ["Combos"] },
  { name: "Bakery", emoji: "🥖", categories: ["Bread & bakery", "Sugar & baking"] },
  {
    name: "Beverages",
    emoji: "🥤",
    categories: [
      "Tea, coffee & chocolate drinks",
      "Milk & dairy",
      "Soft drinks & juice",
      "Water",
      "Ice cream & frozen treats",
      "Breakfast & drinks",
    ],
  },
  { name: "Snacks", emoji: "🍿", categories: ["Biscuits & cookies", "Chocolates & sweets", "Crisps, nuts & snacks"] },
  {
    name: "Staples",
    emoji: "🍚",
    categories: [
      "Rice & grains",
      "Beans, garri & flour",
      "Pasta & noodles",
      "Cooking oil",
      "Tomato paste & soup ingredients",
      "Seasoning & spices",
      "Canned food",
      "Spreads & sauces",
      "Breakfast cereals",
    ],
  },
  { name: "Fresh food", emoji: "🥬", categories: ["Fruits & vegetables", "Eggs, meat & fish"] },
  { name: "Household & health", emoji: "🧴", categories: ["Household & cleaning", "Paper & kitchen", "Personal care"] },
  { name: "Baby", emoji: "🍼", categories: ["Baby care"] },
  { name: "Hair care", emoji: "💇🏾‍♀️", categories: ["Hair care"] },
  { name: "Wine, beer & spirits (18+)", emoji: "🍷", adult: true, categories: ["Wines & spirits", "Beer & bitters"] },
  { name: "Smoking accessories (18+)", emoji: "🔥", adult: true, categories: ["Tobacco & lighters"] },
];

// Puts categories (with their counts) into the sections above; any new
// category goes into "More".
export function groupCategories(categories) {
  const byName = new Map(categories.map((entry) => [entry.name, entry]));
  const used = new Set();
  const groups = GROCERY_GROUPS.map((group) => ({
    ...group,
    entries: group.categories.filter((name) => byName.has(name)).map((name) => (used.add(name), byName.get(name))),
  })).filter((group) => group.entries.length);
  const rest = categories.filter((entry) => !used.has(entry.name));
  if (rest.length) groups.push({ name: "More", emoji: "🛍️", entries: rest });
  return groups;
}
