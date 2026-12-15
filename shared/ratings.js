// Customers rate their rider once per delivered order, within two weeks.

export const RATING_WINDOW_DAYS = 14;
export const MAX_RATING_COMMENT = 300;

// Quick tags shown under the stars: praise for 4–5 stars, problems for 1–3.
export const RATING_TAGS = Object.freeze({
  positive: ["On time", "Friendly", "Careful with items", "Good communication", "Good shopping choices"],
  negative: ["Late", "Rude", "Item damaged", "Wrong items", "Hard to reach"],
});

export function tagsForStars(stars) {
  return stars >= 4 ? RATING_TAGS.positive : RATING_TAGS.negative;
}

export function ratingLabel(stars) {
  return ["", "Very bad", "Bad", "Okay", "Good", "Excellent"][stars] || "";
}

// Validates a customer's rating; returns { ok, value } or { ok: false, error }.
export function parseRating(input) {
  const stars = Number(input?.stars);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return { ok: false, error: "Choose 1 to 5 stars." };
  }

  const allowed = new Set(tagsForStars(stars));
  const rawTags = Array.isArray(input?.tags) ? input.tags : [];
  const tags = [...new Set(rawTags.filter((tag) => typeof tag === "string" && allowed.has(tag)))];

  const comment =
    typeof input?.comment === "string" ? input.comment.trim().replace(/\s+/g, " ") : "";
  if (comment.length > MAX_RATING_COMMENT) {
    return { ok: false, error: `Keep the comment under ${MAX_RATING_COMMENT} characters.` };
  }

  return { ok: true, value: { stars, tags, comment: comment || null } };
}

// Whether a delivered order can still be rated.
export function canRateDelivery(delivery, now = Date.now()) {
  if (delivery?.status !== "delivered" || !delivery?.rider_id) return false;
  // Shopping is paid before it is delivered, so prefer the last update time.
  const deliveredAt = Date.parse(delivery.updated_at || delivery.paid_at || "");
  if (!Number.isFinite(deliveredAt)) return true;
  return now - deliveredAt <= RATING_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}
