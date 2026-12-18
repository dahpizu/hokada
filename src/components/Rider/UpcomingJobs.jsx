import { useCallback, useEffect, useState } from "react";
import { CalendarClock, MapPin } from "lucide-react";
import { riderApiRequest } from "../../lib/riderApi";
import { describeSchedule } from "../../../shared/deliverySlots.js";

function formatNaira(amount) {
  return `₦${Math.round(Number(amount) || 0).toLocaleString("en-NG")}`;
}

function shortPlace(address) {
  return String(address || "").split(",")[0].trim() || "—";
}

function JobLine({ job }) {
  return (
    <>
      <div className="upcoming-when">
        <CalendarClock size={15} />
        {describeSchedule(job.delivery_type, job.scheduled_start, job.scheduled_end)}
      </div>
      <div className="upcoming-route">
        <MapPin size={14} />
        <span>
          {shortPlace(job.pickup_address)} → {shortPlace(job.dropoff_address)}
          {job.distance_km != null && <small> · {Number(job.distance_km).toFixed(1)} km</small>}
        </span>
      </div>
    </>
  );
}

// Scheduled jobs (Afternoon, Tonight, Tomorrow): book them now, start them
// when their time window opens. Nothing is picked up before then.
export default function UpcomingJobs({ blockReason, onTrip, onStarted }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState({ error: "", message: "" });

  const load = useCallback(async () => {
    try {
      setData(await riderApiRequest("/api/rider/upcoming"));
    } catch (error) {
      setNotice({ error: error.message, message: "" });
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [load]);

  async function act(job, action) {
    if (action === "unbook") {
      const ok = window.confirm(
        "Drop this booking? It goes back to other riders. Dropping within 12 hours of the time counts against you."
      );
      if (!ok) return;
    }
    setBusy(job.id);
    setNotice({ error: "", message: "" });
    try {
      const result = await riderApiRequest(`/api/rider/deliveries/${encodeURIComponent(job.id)}/${action}`, {
        method: "POST",
      });
      if (action === "start") {
        onStarted?.();
      } else {
        setNotice({
          error: "",
          message:
            action === "book"
              ? "Booked ✅ We'll remind you 30 minutes before the time window."
              : result.strike
                ? "Booking dropped. It was close to the time, so it counts as a late drop."
                : "Booking dropped.",
        });
      }
      await load();
    } catch (error) {
      setNotice({ error: error.message, message: "" });
    } finally {
      setBusy(null);
    }
  }

  if (!data) return null;
  const { booked = [], open = [], maxBookings = 3 } = data;
  if (booked.length === 0 && open.length === 0) return null;

  return (
    <section className="upcoming-jobs">
      <div className="upcoming-head">
        <strong>Upcoming jobs</strong>
        <span>
          {booked.length}/{maxBookings} booked
        </span>
      </div>
      <p className="upcoming-help">
        Book scheduled jobs now. You start them when their time comes and pick up in the time window, never earlier.
      </p>

      {notice.error && <p className="upcoming-error">{notice.error}</p>}
      {notice.message && <p className="upcoming-message">{notice.message}</p>}

      {booked.map((job) => (
        <article key={job.id} className="upcoming-card booked">
          <div className="upcoming-card-top">
            <span className="upcoming-pill">Booked by you</span>
            <strong>{formatNaira(job.rider_earnings ?? Number(job.delivery_fee) * 0.8)}</strong>
          </div>
          <JobLine job={job} />
          <div className="upcoming-actions">
            <button
              type="button"
              className="upcoming-start"
              disabled={!job.canStart || Boolean(blockReason) || busy === job.id}
              onClick={() => act(job, "start")}
            >
              {job.canStart ? blockReason || (onTrip ? "Add to my trip" : "Start job") : "Starts 30 min before"}
            </button>
            <button type="button" className="upcoming-drop" disabled={busy === job.id} onClick={() => act(job, "unbook")}>
              Drop
            </button>
          </div>
        </article>
      ))}

      {open.map((job) => (
        <article key={job.id} className="upcoming-card">
          <div className="upcoming-card-top">
            <span className="upcoming-pill open">Open</span>
            <strong>{formatNaira(job.rider_earnings ?? Number(job.delivery_fee) * 0.8)}</strong>
          </div>
          <JobLine job={job} />
          <div className="upcoming-actions">
            <button
              type="button"
              className="upcoming-book"
              disabled={booked.length >= maxBookings || busy === job.id}
              onClick={() => act(job, "book")}
            >
              {booked.length >= maxBookings ? `Limit of ${maxBookings} reached` : "Book this job"}
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
