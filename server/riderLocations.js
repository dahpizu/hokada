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

// Distance in metres between two points (close enough for a city).
export function metresBetween(a, b) {
  const toRad = Math.PI / 180;
  const x = (b.lng - a.lng) * toRad * Math.cos(((a.lat + b.lat) / 2) * toRad);
  const y = (b.lat - a.lat) * toRad;
  return Math.sqrt(x * x + y * y) * 6371000;
}

// A stay: the rider kept within STAY_RADIUS_M of one spot for at least STAY_MIN_MINUTES.
export const STAY_MIN_MINUTES = 60;
const STAY_RADIUS_M = 150;
// Phones sometimes skip a few points; a gap longer than this ends the stay.
const STAY_MAX_GAP_MS = 30 * 60 * 1000;
// Stays this close together count as the same place.
const SAME_PLACE_M = 250;

// Every time the rider stayed in one spot an hour or more, oldest first.
export function findStays(pings, { minMinutes = STAY_MIN_MINUTES } = {}) {
  const sorted = [...pings]
    .filter((ping) => Number.isFinite(ping.latitude) && Number.isFinite(ping.longitude))
    .sort((a, b) => Date.parse(a.recorded_at) - Date.parse(b.recorded_at));
  const stays = [];
  let current = null;
  const close = () => {
    if (!current) return;
    // The last point stands for a few more minutes spent there.
    const minutes = Math.round((Date.parse(current.end) - Date.parse(current.start) + PING_EVERY_MS) / 60000);
    if (minutes >= minMinutes) {
      stays.push({
        lat: Number((current.lat / current.count).toFixed(5)),
        lng: Number((current.lng / current.count).toFixed(5)),
        start: current.start,
        end: current.end,
        minutes,
        onJob: current.onJob * 2 >= current.count,
      });
    }
    current = null;
  };
  for (const ping of sorted) {
    const point = { lat: ping.latitude, lng: ping.longitude };
    if (current) {
      const centre = { lat: current.lat / current.count, lng: current.lng / current.count };
      const gap = Date.parse(ping.recorded_at) - Date.parse(current.end);
      if (gap <= STAY_MAX_GAP_MS && metresBetween(centre, point) <= STAY_RADIUS_M) {
        current.count += 1;
        current.lat += point.lat;
        current.lng += point.lng;
        current.end = ping.recorded_at;
        if (ping.on_job) current.onJob += 1;
        continue;
      }
      close();
    }
    current = { count: 1, lat: point.lat, lng: point.lng, start: ping.recorded_at, end: ping.recorded_at, onJob: ping.on_job ? 1 : 0 };
  }
  close();
  return stays;
}

// Places where the rider stayed an hour or more, most total time first.
export function summariseStays(stays, { limit = 10 } = {}) {
  const places = [];
  for (const stay of stays) {
    let place = places.find((p) => metresBetween(p, stay) <= SAME_PLACE_M);
    if (!place) {
      place = { lat: stay.lat, lng: stay.lng, stays: [], days: new Set(), parts: {} };
      places.push(place);
    }
    place.stays.push(stay);
    place.days.add(lagosDay(stay.start));
    const part = partOfDay(stay.start);
    place.parts[part] = (place.parts[part] || 0) + stay.minutes;
  }
  return places
    .map((place) => {
      const total = place.stays.reduce((sum, stay) => sum + stay.minutes, 0);
      const latest = place.stays[place.stays.length - 1];
      return {
        lat: place.stays[0].lat,
        lng: place.stays[0].lng,
        times: place.stays.length,
        days: place.days.size,
        totalMinutes: total,
        longestMinutes: Math.max(...place.stays.map((stay) => stay.minutes)),
        mostly: Object.entries(place.parts).sort((a, b) => b[1] - a[1])[0][0],
        lastStay: { start: latest.start, end: latest.end, minutes: latest.minutes },
      };
    })
    .sort((a, b) => b.totalMinutes - a.totalMinutes || b.times - a.times)
    .slice(0, limit);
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
