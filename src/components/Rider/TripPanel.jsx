import { useEffect, useMemo, useState } from "react";
import { riderPayFor } from "../../../shared/pricing.js";
import { Flag, MapPin, Navigation, Package, Plus } from "lucide-react";
import { riderApiRequest } from "../../lib/riderApi";
import { askFirst } from "../../lib/permissionPrimer";
import { MAX_TRIP_JOBS, planRoute, routeMapsUrl } from "../../../shared/trips.js";

function formatNaira(amount) {
  return `₦${Math.round(Number(amount) || 0).toLocaleString("en-NG")}`;
}

function shortPlace(address) {
  return String(address || "").split(",")[0].trim() || "—";
}

function shortId(id) {
  return String(id || "").slice(0, 4).toUpperCase();
}

// Where the rider is now, to order the stops from here. Best effort only.
function useRiderPosition() {
  const [position, setPosition] = useState(null);
  useEffect(() => {
    if (!navigator.geolocation) return undefined;
    let active = true;
    askFirst("location").then((answer) => {
      if (!active || answer !== "go") return;
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => active && setPosition({ lat: coords.latitude, lng: coords.longitude }),
        () => {},
        { maximumAge: 60000, timeout: 10000 }
      );
    });
    return () => {
      active = false;
    };
  }, []);
  return position;
}

// A combined trip: every stop in a suggested order, plus nearby jobs from
// the same time window the rider can add.
export default function TripPanel({ trip, focusedId, suggestions, onFocus, onAdded }) {
  const position = useRiderPosition();
  const route = useMemo(() => planRoute(trip, position), [trip, position]);
  const mapsUrl = routeMapsUrl(route);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState("");
  // Short labels (A, B, C) so stops of the same delivery are easy to match.
  const letters = useMemo(() => new Map(trip.map((item, index) => [item.id, String.fromCharCode(65 + index)])), [trip]);

  async function addToTrip(job) {
    setBusy(job.id);
    setError("");
    try {
      const { delivery } = await riderApiRequest(`/api/rider/deliveries/${encodeURIComponent(job.id)}/accept`, {
        method: "POST",
        body: "{}",
      });
      onAdded(delivery);
    } catch (addError) {
      setError(addError.message || "Could not add this delivery.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="trip-panel">
      {trip.length > 1 && (
        <>
          <div className="trip-head">
            <strong>Your route</strong>
            <span>{route.length} stops</span>
          </div>
          <p className="trip-help">Tap a stop to open that delivery. The order below is the shortest we found.</p>
          <ol className="trip-stops">
            {route.map((stop, index) => (
              <li key={`${stop.deliveryId}-${stop.kind}`}>
                <button
                  type="button"
                  className={`trip-stop ${stop.deliveryId === focusedId ? "focused" : ""}`}
                  onClick={() => onFocus(stop.deliveryId)}
                >
                  <span className={`trip-stop-num ${stop.kind}`}>{index + 1}</span>
                  <span className="trip-stop-text">
                    <small>
                      {stop.kind === "pickup" ? <Package size={12} /> : <Flag size={12} />}
                      {stop.kind === "pickup" ? "Pick up" : "Drop off"} · Delivery {letters.get(stop.deliveryId)} #
                      {shortId(stop.deliveryId)}
                    </small>
                    <span>{shortPlace(stop.address)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {mapsUrl && (
            <a className="trip-maps" href={mapsUrl} target="_blank" rel="noreferrer">
              <Navigation size={16} /> Open whole route in Google Maps
            </a>
          )}
        </>
      )}

      {suggestions.length > 0 && trip.length < MAX_TRIP_JOBS && (
        <div className="trip-suggestions">
          <div className="trip-head">
            <strong>Add a nearby delivery</strong>
            <span>
              {trip.length}/{MAX_TRIP_JOBS} on trip
            </span>
          </div>
          <p className="trip-help">Same time window, close to your route. More deliveries, more money per trip.</p>
          {error && <p className="upcoming-error">{error}</p>}
          {suggestions.map((job) => (
            <div key={job.id} className="trip-suggestion">
              <div className="trip-suggestion-top">
                <strong>{formatNaira(riderPayFor(job))}</strong>
                <span>{job.km_from_trip} km from your route</span>
              </div>
              <div className="upcoming-route">
                <MapPin size={14} />
                <span>
                  {shortPlace(job.pickup_address)} → {shortPlace(job.dropoff_address)}
                  {job.distance_km != null && <small> · {Number(job.distance_km).toFixed(1)} km</small>}
                </span>
              </div>
              <button
                type="button"
                className="trip-add"
                disabled={Boolean(busy)}
                onClick={() => addToTrip(job)}
              >
                <Plus size={16} /> {busy === job.id ? "Adding…" : "Add to my trip"}
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
