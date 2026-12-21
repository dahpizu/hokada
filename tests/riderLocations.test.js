import test from "node:test";
import assert from "node:assert/strict";
import { PING_EVERY_MS, createRiderLocations, summarisePlaces, validPoint } from "../server/riderLocations.js";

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
