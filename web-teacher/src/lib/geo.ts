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

/** Haversine great-circle distance in kilometers (zero external API cost). */
export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatDistanceAr(km: number): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) {
    const meters = Math.max(50, Math.round((km * 1000) / 50) * 50);
    return `${meters} م منك`;
  }
  if (km < 10) return `${km.toFixed(1)} كم منك`;
  return `${Math.round(km)} كم منك`;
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
