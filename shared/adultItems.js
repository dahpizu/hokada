// Price-list categories only adults may order. The customer confirms they're
// 18 or older, and the rider checks the receiver is an adult at the door.
export const ADULT_CATEGORIES = ["Wines & spirits", "Beer & bitters", "Tobacco & lighters"];

export function isAdultCategory(category) {
  return ADULT_CATEGORIES.includes(category);
}

export function hasAdultItems(lines = []) {
  return lines.some((line) => line?.adult === true);
}
