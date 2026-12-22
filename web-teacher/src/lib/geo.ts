export interface GeoPoint {
  lat: number;
  lng: number;
}

/** Round coordinates slightly (4 decimals ≈ 11 m) for center privacy. */
export function roundCoord(val: number, decimals = 4): number {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

export function isValidGeoPoint(lat: unknown, lng: unknown): lat is number {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/**
 * Extracts `{ lat, lng }` from common Google Maps URLs or plain "lat, lng" text
 * with zero API keys or network calls.
 */
export function parseLatLngFromMapsUrl(input: string): GeoPoint | null {
  const s = String(input || '').trim();
  if (!s) return null;

  const patterns = [
    /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/, // .../@30.0444,31.2357,15z
    /[?&]q=(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/, // ...?q=30.0444,31.2357
    /[?&]ll=(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/, // ...?ll=30.0444,31.2357
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, // ...!3d30.0444!4d31.2357
    /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/, // "30.0444, 31.2357"
  ];

  for (const re of patterns) {
    const m = s.match(re);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (isValidGeoPoint(lat, lng)) {
      return { lat: roundCoord(lat), lng: roundCoord(lng) };
    }
  }
  return null;
}

export function buildDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}
