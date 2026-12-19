// HOKADA delivers within Lagos only. A generous box around Lagos State:
// Badagry in the west to Epe/Lekki Free Zone in the east, the lagoon coast
// in the south to Alagbado/Ikorodu in the north. A few border towns just
// outside Lagos (e.g. Agbara) also fall inside; that's fine.
export const SERVICE_AREA = Object.freeze({
  minLat: 6.36,
  maxLat: 6.74,
  minLng: 2.7,
  maxLng: 4.36,
});

export const SERVICE_AREA_MESSAGE =
  "HOKADA only delivers within Lagos for now. Choose pickup and drop-off addresses in Lagos.";

export function inServiceArea(lat, lng) {
  const a = SERVICE_AREA;
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= a.minLat &&
    lat <= a.maxLat &&
    lng >= a.minLng &&
    lng <= a.maxLng
  );
}
