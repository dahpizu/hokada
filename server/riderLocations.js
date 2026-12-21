// Rider location history: where a rider has been while online or on a job,
// so HOKADA can follow up if an order goes missing. Admin only. Riders are
// told about it in the app and the privacy policy. Kept 90 days.

export const KEEP_DAYS = 90;
// At most one saved point per rider in this time (the app sends more often).
export const PING_EVERY_MS = 4 * 60 * 1000;
// Points worse than this (metres) say little about where someone is.
const WORST_ACCURACY = 500;
// Places are grouped into squares about 200 m across.
const CELL = 0.002;

const LAGOS_OFFSET_MS = 60 * 60 * 1000;

function partOfDay(time) {
  const hour = new Date(Date.parse(time) + LAGOS_OFFSET_MS).getUTCHours();
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

const lagosDay = (time) => new Date(Date.parse(time) + LAGOS_OFFSET_MS).toISOString().slice(0, 10);

// The places a rider spends most time at, from their saved points (any order).
export function summarisePlaces(pings, { limit = 10 } = {}) {
  const cells = new Map();
  for (const ping of pings) {
    const key = `${Math.round(ping.latitude / CELL)}:${Math.round(ping.longitude / CELL)}`;
    let cell = cells.get(key);
    if (!cell) {
      cell = { count: 0, lat: 0, lng: 0, days: new Set(), parts: {}, first: ping.recorded_at, last: ping.recorded_at, onJob: 0 };
      cells.set(key, cell);
    }
    cell.count += 1;
    cell.lat += ping.latitude;
    cell.lng += ping.longitude;
    cell.days.add(lagosDay(ping.recorded_at));
    const part = partOfDay(ping.recorded_at);
    cell.parts[part] = (cell.parts[part] || 0) + 1;
    if (ping.on_job) cell.onJob += 1;
    if (ping.recorded_at < cell.first) cell.first = ping.recorded_at;
    if (ping.recorded_at > cell.last) cell.last = ping.recorded_at;
  }
  return [...cells.values()]
    .sort((a, b) => b.count - a.count || b.days.size - a.days.size)
    .slice(0, limit)
    .map((cell) => ({
      lat: Number((cell.lat / cell.count).toFixed(5)),
      lng: Number((cell.lng / cell.count).toFixed(5)),
      points: cell.count,
      // Each saved point stands for about PING_EVERY_MS of time there.
      minutes: Math.round((cell.count * PING_EVERY_MS) / 60000),
      days: cell.days.size,
      mostly: Object.entries(cell.parts).sort((a, b) => b[1] - a[1])[0][0],
      onJobShare: Math.round((cell.onJob / cell.count) * 100),
      firstSeen: cell.first,
      lastSeen: cell.last,
    }));
}

export function validPoint(body) {
  const { latitude, longitude, accuracy } = body || {};
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return null;
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
  if (accuracy !== null && accuracy !== undefined && !Number.isFinite(accuracy)) return null;
  return { latitude, longitude, accuracy: Number.isFinite(accuracy) ? accuracy : null };
}

export function createRiderLocations({ supabase }) {
  const lastSaved = new Map();
  let lastCleanup = 0;

  // Save a point if enough time has passed since the rider's last one.
  async function record(riderId, point, { onJob = false } = {}) {
    if (!point) return false;
    if (point.accuracy !== null && point.accuracy > WORST_ACCURACY) return false;
    const now = Date.now();
    if (now - (lastSaved.get(riderId) || 0) < PING_EVERY_MS) return false;
    lastSaved.set(riderId, now);
    const { error } = await supabase.from("rider_location_pings").insert({
      rider_id: riderId,
      latitude: point.latitude,
      longitude: point.longitude,
      accuracy: point.accuracy,
      on_job: onJob,
    });
    if (error) {
      lastSaved.delete(riderId);
      console.error("Could not save rider location point:", error.message);
      return false;
    }
    if (now - lastCleanup > 24 * 3600 * 1000) {
      lastCleanup = now;
      const cutoff = new Date(now - KEEP_DAYS * 24 * 3600 * 1000).toISOString();
      const { error: cleanupError } = await supabase.from("rider_location_pings").delete().lt("recorded_at", cutoff);
      if (cleanupError) console.error("Could not clear old rider locations:", cleanupError.message);
    }
    return true;
  }

  // Everything kept for one rider, newest first (read in pages of 1,000).
  async function history(riderId) {
    const since = new Date(Date.now() - KEEP_DAYS * 24 * 3600 * 1000).toISOString();
    const rows = [];
    for (let from = 0; from < 40000; from += 1000) {
      const { data, error } = await supabase
        .from("rider_location_pings")
        .select("latitude, longitude, accuracy, on_job, recorded_at")
        .eq("rider_id", riderId)
        .gte("recorded_at", since)
        .order("recorded_at", { ascending: false })
        .range(from, from + 999);
      if (error) throw error;
      rows.push(...data);
      if (data.length < 1000) break;
    }
    return rows;
  }

  return { record, history };
}
