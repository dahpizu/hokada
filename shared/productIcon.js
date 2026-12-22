// A picture for a grocery item when no photo has been uploaded yet: the
// closest emoji to the product (fish, turkey, yam, pepper, noodles…).
const RULES = [
  [/indomie|noodle/, "🍜"],
  [/salt|seasoning|maggi|knorr|cube|spice|curry|thyme|onga/, "🧂"],
  [/ice cream|fanice|fandango|fanyogo|magnum|cornetto|lolly/, "🍦"],
  [/turkey/, "🦃"],
  [/fish|panla|hake|croaker|titus|mackerel|tilapia|sardine|pilchard|tuna|stockfish|eja/, "🐟"],
  [/prawn|shrimp|crayfish|periwinkle/, "🦐"],
  [/chicken|gizzard|drumstick|lap|wing/, "🍗"],
  [/beef|goat|meat|shaki|ponmo|corned|luncheon|minced/, "🥩"],
  [/sausage|hot dog|vienna/, "🌭"],
  [/egg/, "🥚"],
  [/snail/, "🐌"],
  [/yam|elubo|poundo|cocoyam/, "🍠"],
  [/potato/, "🥔"],
  [/plantain|banana/, "🍌"],
  [/pepper|tatashe|rodo|chilli|yaji|shito|ata/, "🌶️"],
  [/tomato|tasty tom|gino|derica/, "🍅"],
  [/onion|garlic/, "🧅"],
  [/spaghetti|macaroni|pasta|spaghettini/, "🍝"],
  [/rice/, "🍚"],
  [/bean|moin|akara/, "🫘"],
  [/garri|semovita|semolina|flour|fufu|pap|ogi|custard/, "🥣"],
  [/oil/, "🫗"],
  [/milk|peak|dano|cowbell|loya|three crowns|hollandia|yoghurt|cheese|butter|cream/, "🥛"],
  [/milo|bournvita|ovaltine|chocolate drink|hot chocolate/, "☕"],
  [/tea|coffee|nescaf/, "☕"],
  [/water/, "💧"],
  [/coca|pepsi|fanta|sprite|7up|cola|malt|drink|juice|chivita|5 alive|five alive|zobo|kunu|bigi|energy|red bull|monster/, "🥤"],
  [/bread|bun|croissant|doughnut|pie|cake|roll/, "🍞"],
  [/biscuit|cookie|cracker|wafer|digestive/, "🍪"],
  [/chocolate|kitkat|snickers|bounty|twix|mars|toblerone|ferrero|kinder|maltesers|m&m/, "🍫"],
  [/sweet|candy|lollipop|gum|mint|toffee|eclair/, "🍬"],
  [/chips|crisps|pringles|doritos|lay's|popcorn|chin chin|kokoro|plantain chips/, "🍿"],
  [/nut|almond|cashew|peanut|groundnut|kuli/, "🥜"],
  [/apple/, "🍎"],
  [/orange|tangerine|lime|lemon/, "🍊"],
  [/pineapple/, "🍍"],
  [/watermelon/, "🍉"],
  [/mango/, "🥭"],
  [/avocado/, "🥑"],
  [/carrot/, "🥕"],
  [/cabbage|lettuce|ugu|spinach|efo|leaf|leaves|broccoli|cauliflower/, "🥬"],
  [/cucumber/, "🥒"],
  [/corn|maize/, "🌽"],
  [/coconut/, "🥥"],
  [/grape/, "🍇"],
  [/strawberr/, "🍓"],
  [/sugar|honey|jam|nutella|spread/, "🍯"],
  [/diaper|pampers|huggies|molfix|baby|formula|cerelac/, "🍼"],
  [/soap|shampoo|lotion|deodorant|toothpaste|toothbrush|vaseline|cream|pad/, "🧴"],
  [/detergent|bleach|cleaner|harpic|sponge|mop|broom|bucket/, "🧽"],
  [/tissue|toilet roll|napkin|serviette|kitchen towel/, "🧻"],
];

export function productEmoji(name, category = "") {
  // The name decides first ("Chicken Wings" in "Eggs, meat & fish" is chicken).
  for (const text of [String(name).toLowerCase(), String(category).toLowerCase()]) {
    for (const [pattern, emoji] of RULES) if (pattern.test(text)) return emoji;
  }
  return "🛍️";
}
