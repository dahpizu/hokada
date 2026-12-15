import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { customerApiRequest } from "../../lib/customerApi";
import { MAX_RATING_COMMENT, ratingLabel, tagsForStars } from "../../../shared/ratings.js";

function Stars({ value, size = 18 }) {
  return (
    <span className="rate-stars-static" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} className={n <= value ? "on" : ""} />
      ))}
    </span>
  );
}

// "How was your rider?" after delivery: 1–5 stars, quick tags, a comment.
export default function RateRider({ deliveryId }) {
  const [state, setState] = useState(null);
  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState([]);
  const [comment, setComment] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [justRated, setJustRated] = useState(false);

  useEffect(() => {
    let active = true;
    customerApiRequest(`/api/deliveries/${encodeURIComponent(deliveryId)}/rating`)
      .then((result) => active && setState(result))
      .catch(() => active && setState(null));
    return () => {
      active = false;
    };
  }, [deliveryId]);

  if (!state || (!state.rating && !state.canRate)) return null;

  if (state.rating) {
    return (
      <section className="rate-rider rated">
        <strong>{justRated ? "Thanks for your rating! 🙏" : "Your rating"}</strong>
        <Stars value={state.rating.stars} size={22} />
        {(state.rating.tags?.length > 0 || state.rating.comment) && (
          <p>{[state.rating.tags?.join(", "), state.rating.comment].filter(Boolean).join(" · ")}</p>
        )}
      </section>
    );
  }

  function pickStars(value) {
    setStars(value);
    // Tags differ for good and bad ratings; drop ones that no longer apply.
    setTags((previous) => previous.filter((tag) => tagsForStars(value).includes(tag)));
  }

  function toggleTag(tag) {
    setTags((previous) => (previous.includes(tag) ? previous.filter((t) => t !== tag) : [...previous, tag]));
  }

  async function submit() {
    setSaving(true);
    setError("");
    try {
      const result = await customerApiRequest(`/api/deliveries/${encodeURIComponent(deliveryId)}/rating`, {
        method: "POST",
        body: JSON.stringify({ stars, tags, comment }),
      });
      setState({ ...state, rating: result.rating, canRate: false });
      setJustRated(true);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rate-rider">
      <strong>How was {state.riderName || "your rider"}?</strong>
      <div className="rate-stars" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={stars === n}
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
            className={n <= stars ? "on" : ""}
            onClick={() => pickStars(n)}
          >
            <Star size={34} />
          </button>
        ))}
      </div>
      <span className="rate-label">{stars ? ratingLabel(stars) : "Tap a star"}</span>

      {stars > 0 && (
        <>
          <div className="rate-tags">
            {tagsForStars(stars).map((tag) => (
              <button
                key={tag}
                type="button"
                className={tags.includes(tag) ? "chosen" : ""}
                aria-pressed={tags.includes(tag)}
                onClick={() => toggleTag(tag)}
              >
                {tag}
              </button>
            ))}
          </div>
          <textarea
            value={comment}
            onChange={(event) => setComment(event.target.value)}
            maxLength={MAX_RATING_COMMENT}
            rows={2}
            placeholder={stars >= 4 ? "Anything else? (optional)" : "What went wrong? (optional)"}
          />
          {error && <p className="rate-error">{error}</p>}
          <button type="button" className="primary-button full-width" onClick={submit} disabled={saving}>
            {saving ? "Sending…" : "Submit rating"}
          </button>
        </>
      )}
    </section>
  );
}
