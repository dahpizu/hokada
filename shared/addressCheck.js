// A delivery address needs three things so a rider can find the door:
// a house number, a street name, and the area or city.
const STREET_WORD =
  /\b(street|str|st|road|rd|avenue|ave|close|cl|crescent|cres|way|lane|ln|drive|dr|estate|est|layout|expressway|express|boulevard|blvd|link|highway|hwy|court|ct|place|pl|square|sq|terrace|junction|bypass|bridge|street)\b/i;
const NUMBER = /(^|[\s,#/])(no\.?\s*)?\d+[a-z]?\b/i;
const NUMBER_WORD = /\b(plot|block|blk|house|flat|apt|apartment|suite)\s*[a-z0-9]+/i;

export function addressParts(text) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  const parts = clean.split(",").map((part) => part.trim()).filter(Boolean);
  const number = NUMBER.test(clean) || NUMBER_WORD.test(clean);
  // Street: a street word, or at least one real word beside the number.
  const firstWords = (parts[0] || "")
    .replace(/\b(no\.?|plot|block|blk|house|flat|apt)\b/gi, " ")
    .replace(/\d+[a-z]?\b/gi, " ")
    .split(/\s+/)
    .filter((word) => /[a-z]{2,}/i.test(word));
  const street = STREET_WORD.test(clean) || firstWords.length >= 1;
  // Area: a later comma part with a real place name, after the part that has
  // the street ("1, 3 Oranfe close" has no area: "3 Oranfe close" is the street).
  // "Lagos" alone is too big to find a door, so it doesn't count as the area.
  const streetAt = parts.findIndex((part) => /[a-z]{2,}/i.test(part));
  const area =
    streetAt !== -1 &&
    parts.slice(streetAt + 1).some((part) => /[a-z]{3,}/i.test(part.replace(/\b(lagos|nigeria|state)\b/gi, "")));
  return { number, street, area };
}

export const ADDRESS_PART_LABELS = [
  ["number", "House number"],
  ["street", "Street name"],
  ["area", "Area / city"],
];

// The first thing missing, as a sentence; "" when the address is complete.
export function addressProblem(text) {
  const { number, street, area } = addressParts(text);
  if (!number) return "Add the house number, e.g. “12 Adeola Street, Ikotun”.";
  if (!street) return "Add the street name, e.g. “12 Adeola Street, Ikotun”.";
  if (!area) return "Add the area after a comma (not just Lagos), e.g. “12 Adeola Street, Ikotun”.";
  return "";
}
