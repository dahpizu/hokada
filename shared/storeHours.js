// Store opening hours, in Lagos time (UTC+1 all year, no daylight saving).
// A store takes new shopping orders from when it opens until LAST_ORDER_MINUTES
// before it closes, so the rider has time to shop. open24h stores always do.

export const LAST_ORDER_MINUTES = 45;
const LAGOS_OFFSET_MINUTES = 60;

// "08:00" or "08:00:00" → minutes after midnight; null if invalid.
export function timeToMinutes(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(String(value ?? ""));
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function lagosMinutes(now = new Date()) {
  const utc = now.getUTCHours() * 60 + now.getUTCMinutes();
  return (utc + LAGOS_OFFSET_MINUTES) % 1440;
}

// "08:00" → "8am", "21:30" → "9:30pm", "00:00" → "midnight", "12:00" → "noon".
export function clockText(value) {
  const minutes = timeToMinutes(value);
  if (minutes == null) return "";
  if (minutes === 0) return "midnight";
  if (minutes === 720) return "noon";
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  const twelve = hour % 12 || 12;
  return `${twelve}${minute ? `:${String(minute).padStart(2, "0")}` : ""}${hour < 12 ? "am" : "pm"}`;
}

// Is `minute` inside [start, end)? Handles hours that run past midnight (e.g. 8pm–2am).
function within(minute, start, end) {
  return start <= end ? minute >= start && minute < end : minute >= start || minute < end;
}

// { open, closingSoon, label, opensText } for a store at `now`.
// store: { opens_at, closes_at, open_24h }
export function storeStatus(store, now = new Date()) {
  if (store?.open_24h) return { open: true, closingSoon: false, label: "Open 24 hours" };
  const opens = timeToMinutes(store?.opens_at);
  const closes = timeToMinutes(store?.closes_at);
  if (opens == null || closes == null || opens === closes) {
    return { open: true, closingSoon: false, label: "" };
  }
  const minute = lagosMinutes(now);
  const lastOrder = (closes - LAST_ORDER_MINUTES + 1440) % 1440;
  const hours = `${clockText(store.opens_at)}–${clockText(store.closes_at)}`;
  if (within(minute, opens, lastOrder)) {
    const minutesLeft = (lastOrder - minute + 1440) % 1440;
    return {
      open: true,
      closingSoon: minutesLeft <= 60,
      label: minutesLeft <= 60 ? `Last orders ${clockText(minutesToTime(lastOrder))}` : `Open · ${hours}`,
      hours,
    };
  }
  return { open: false, closingSoon: false, label: `Closed · opens ${clockText(store.opens_at)}`, hours };
}

function minutesToTime(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
