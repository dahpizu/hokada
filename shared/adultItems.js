// Price-list categories only adults may order. The customer confirms they're
// 18 or older, and the rider checks the receiver is an adult at the door.
export const ADULT_CATEGORIES = ["Wines & spirits", "Beer & bitters", "Tobacco & lighters"];

export function isAdultCategory(category) {
  return ADULT_CATEGORIES.includes(category);
}

export function hasAdultItems(lines = []) {
  return lines.some((line) => line?.adult === true);
}

// Items customers type in themselves: names that are clearly alcohol or
// tobacco count as 18+ too. ("Malta" drinks and ginger aren't alcohol.)
const ADULT_WORDS = [
  "beer", "lager", "stout", "wine", "wines", "whisky", "whiskey", "vodka", "gin", "rum", "brandy", "cognac",
  "tequila", "champagne", "liquor", "liqueur", "schnapps", "bitters", "alcohol", "alcoholic", "spirits",
  "hennessy", "jameson", "smirnoff", "baileys", "heineken", "guinness", "budweiser", "desperados", "orijin",
  "trophy", "goldberg", "hero lager", "star lager", "33 export", "tiger beer", "jagermeister", "jägermeister",
  "martell", "remy martin", "rémy martin", "glenfiddich", "johnnie walker", "chivas", "absolut", "bacardi",
  "captain morgan", "four cousins", "4th street", "campari", "agbo jedi", "kaiun", "squadron", "chelsea dry",
  "seaman's schnapps", "action bitters", "alomo", "origin bitters", "flying fish", "smirnoff ice",
  "cigarette", "cigarettes", "cigar", "cigars", "tobacco", "vape", "vapes", "shisha", "hookah", "lighter",
  "lighters", "rolling paper", "rolling papers", "raw papers", "grinder", "benson", "marlboro", "rothmans",
  "dunhill", "pall mall", "st moritz",
];
const ADULT_PATTERN = new RegExp(
  `(^|[^a-z0-9])(${ADULT_WORDS.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})($|[^a-z0-9])`,
  "i"
);

export function looksAdultName(name) {
  const text = String(name || "").toLowerCase();
  if (/\bmalt(a|ina)?\b|non[- ]?alcoholic|alcohol[- ]free|0\.0%|wine gums?|rum (and |& )?raisin|gin(ger)? ?bread/.test(text)) return false;
  return ADULT_PATTERN.test(text);
}
