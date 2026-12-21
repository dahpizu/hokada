// Orders made from this time need the receiver's 4-digit delivery code to finish.
// (Older orders, made before the code existed, finish without it.)
export const CODE_REQUIRED_FROM = Date.parse("2026-12-21T01:00:00Z");

export function orderNeedsCode(delivery) {
  const created = Date.parse(delivery?.created_at || "");
  return Number.isFinite(created) && created >= CODE_REQUIRED_FROM;
}
