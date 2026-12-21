import test from "node:test";
import assert from "node:assert/strict";
import {
  PING_EVERY_MS,
  createRiderLocations,
  findStays,
  metresBetween,
  summarisePlaces,
  summariseStays,
  validPoint,
} from "../server/riderLocations.js";

const at = (iso) => new Date(iso).toISOString();

test("places: groups nearby points and ranks by time spent", () => {
  const home = { latitude: 6.5095, longitude: 3.3711 };
  const market = { latitude: 6.4654, longitude: 3.3586 };
  const pings = [];
  // 3 nights at "home" (22:00 Lagos = 21:00 UTC), a few metres apart.
  for (const day of ["2026-12-01", "2026-12-02", "2026-12-03"]) {
    for (let i = 0; i < 4; i++) {
      pings.push({ latitude: home.latitude + i * 0.0001, longitude: home.longitude, on_job: false, recorded_at: at(`${day}T21:0${i}:00Z`) });
    }
  }
  pings.push({ ...market, on_job: true, recorded_at: at("2026-12-02T10:00:00Z") });
  const places = summarisePlaces(pings);
  assert.equal(places.length, 2);
  assert.equal(places[0].points, 12);
  assert.equal(places[0].days, 3);
  assert.equal(places[0].mostly, "night");
  assert.equal(places[0].onJobShare, 0);
  assert.equal(places[0].minutes, Math.round((12 * PING_EVERY_MS) / 60000));
  assert.ok(Math.abs(places[0].lat - 6.50965) < 0.001);
  assert.equal(places[1].mostly, "morning");
  assert.equal(places[1].onJobShare, 100);
  assert.equal(places[0].lastSeen, at("2026-12-03T21:03:00Z"));
});

test("places: empty history gives no places", () => {
  assert.deepEqual(summarisePlaces([]), []);
});

test("validPoint rejects bad coordinates", () => {
  assert.equal(validPoint({ latitude: 100, longitude: 3 }), null);
  assert.equal(validPoint({ latitude: "6.5", longitude: 3 }), null);
  assert.equal(validPoint({ latitude: 6.5, longitude: 3, accuracy: "x" }), null);
  assert.deepEqual(validPoint({ latitude: 6.5, longitude: 3.3 }), { latitude: 6.5, longitude: 3.3, accuracy: null });
});

test("record: saves at most one point per rider every few minutes, skips poor accuracy", async () => {
  const inserted = [];
  const supabase = {
    from: () => ({
      insert: async (row) => {
        inserted.push(row);
        return { error: null };
      },
      delete: () => ({ lt: async () => ({ error: null }) }),
    }),
  };
  const locations = createRiderLocations({ supabase });
  const point = { latitude: 6.5, longitude: 3.3, accuracy: 20 };
  assert.equal(await locations.record("r1", { ...point, accuracy: 2000 }), false);
  assert.equal(await locations.record("r1", point, { onJob: true }), true);
  assert.equal(await locations.record("r1", point), false);
  assert.equal(await locations.record("r2", point), true);
  assert.equal(inserted.length, 2);
  assert.equal(inserted[0].on_job, true);
});

// ---- Long stays (1 hour or more in one spot) ----

const YABA = { latitude: 6.5095, longitude: 3.3711 };
const SURULERE = { latitude: 6.5, longitude: 3.3533 };
const after = (startIso, minutes) => new Date(Date.parse(startIso) + minutes * 60000).toISOString();
// One point every 4 minutes from `start` for `count` points, jiggling a few metres.
const pingsAt = (place, start, count, extra = {}) =>
  Array.from({ length: count }, (_, i) => ({
    latitude: place.latitude + (i % 3) * 0.0002,
    longitude: place.longitude - (i % 2) * 0.0002,
    recorded_at: after(start, i * 4),
    on_job: false,
    ...extra,
  }));

test("metresBetween is about right across Lagos", () => {
  const d = metresBetween({ lat: YABA.latitude, lng: YABA.longitude }, { lat: SURULERE.latitude, lng: SURULERE.longitude });
  assert.ok(d > 2000 && d < 2400, String(d));
});

test("an hour or more in one spot is a stay; less is not", () => {
  const long = pingsAt(YABA, "2026-12-21T09:00:00Z", 16); // 60 min + last point = 64
  const short = pingsAt(SURULERE, "2026-12-21T12:00:00Z", 10); // about 40 min
  const stays = findStays([...short, ...long].reverse());
  assert.equal(stays.length, 1);
  assert.equal(stays[0].start, "2026-12-21T09:00:00.000Z");
  assert.ok(stays[0].minutes >= 60);
  assert.ok(metresBetween(stays[0], { lat: YABA.latitude, lng: YABA.longitude }) < 100);
});

test("a long gap in the points ends the stay", () => {
  const before = pingsAt(YABA, "2026-12-21T09:00:00Z", 8); // ~30 min
  const later = pingsAt(YABA, "2026-12-21T11:00:00Z", 8); // after a 1.5 h gap
  assert.equal(findStays([...before, ...later]).length, 0);
});

test("moving away ends the stay", () => {
  const pings = [...pingsAt(YABA, "2026-12-21T09:00:00Z", 10), ...pingsAt(SURULERE, "2026-12-21T09:40:00Z", 10)];
  assert.equal(findStays(pings).length, 0);
});

test("stays at the same place add up, most total time first", () => {
  const pings = [
    ...pingsAt(YABA, "2026-12-19T09:00:00Z", 20),
    ...pingsAt(SURULERE, "2026-12-20T13:00:00Z", 50),
    ...pingsAt(YABA, "2026-12-21T09:00:00Z", 20),
  ];
  const places = summariseStays(findStays(pings));
  assert.equal(places.length, 2);
  assert.equal(places[0].times, 1); // Surulere: one long afternoon
  assert.ok(places[0].totalMinutes > 150);
  assert.equal(places[0].mostly, "afternoon");
  assert.equal(places[1].times, 2); // Yaba: two mornings
  assert.equal(places[1].days, 2);
  assert.equal(places[1].lastStay.start, "2026-12-21T09:00:00.000Z");
});
