// Rider levels: how much shopping money a rider can be trusted with.
// New riders start small; finished jobs and good ratings raise the limit.
// HOKADA can also set a rider's level by hand.
export const RIDER_LEVELS = Object.freeze({
  starter: { label: "Starter", limit: 30000 },
  trusted: { label: "Trusted", limit: 100000 },
  top: { label: "Top", limit: 300000 },
});
export const TRUSTED_AFTER_JOBS = 5;
export const TOP_AFTER_JOBS = 20;
export const TOP_MIN_RATINGS = 5;
export const TOP_MIN_RATING = 4.6;
export const TRUSTED_MIN_RATING = 4.3;
export const LOW_RATING = 4.0;

function automaticLevel(completed, rating, ratingCount) {
  if (ratingCount >= 3 && rating < LOW_RATING) return "starter";
  if (completed >= TOP_AFTER_JOBS && ratingCount >= TOP_MIN_RATINGS && rating >= TOP_MIN_RATING) return "top";
  if (completed >= TRUSTED_AFTER_JOBS && (ratingCount < 3 || rating >= TRUSTED_MIN_RATING)) return "trusted";
  return "starter";
}

// What would raise this rider to the next level, in words; "" at the top.
function nextStepText(level, completed, rating, ratingCount) {
  if (level === "top") return "";
  if (level === "starter") {
    if (ratingCount >= 3 && rating < LOW_RATING) return "Keep your rating above 4.0 to unlock bigger shopping jobs.";
    const left = Math.max(0, TRUSTED_AFTER_JOBS - completed);
    return `Finish ${left} more job${left === 1 ? "" : "s"} to become Trusted (shopping up to ₦${RIDER_LEVELS.trusted.limit.toLocaleString("en-NG")}).`;
  }
  const left = Math.max(0, TOP_AFTER_JOBS - completed);
  const parts = [];
  if (left) parts.push(`finish ${left} more job${left === 1 ? "" : "s"}`);
  if (ratingCount < TOP_MIN_RATINGS || rating < TOP_MIN_RATING) parts.push(`keep a ${TOP_MIN_RATING}★ rating from at least ${TOP_MIN_RATINGS} customers`);
  const how = parts.join(" and ");
  return `To become Top (shopping up to ₦${RIDER_LEVELS.top.limit.toLocaleString("en-NG")}), ${how}.`;
}

export function riderLevel({ completed = 0, rating = null, ratingCount = 0, override = null } = {}) {
  const score = Number(rating) || 0;
  const count = Number(ratingCount) || 0;
  const done = Number(completed) || 0;
  const auto = automaticLevel(done, score, count);
  const level = Object.hasOwn(RIDER_LEVELS, override ?? "") ? override : auto;
  return {
    level,
    label: RIDER_LEVELS[level].label,
    limit: RIDER_LEVELS[level].limit,
    auto,
    setByHokada: Object.hasOwn(RIDER_LEVELS, override ?? ""),
    next: Object.hasOwn(RIDER_LEVELS, override ?? "") ? "" : nextStepText(level, done, score, count),
  };
}
