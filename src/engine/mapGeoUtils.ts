export interface GeoPoint {
  lat: number;
  lon: number;
}

export interface WorldTeleportPreset {
  id: string;
  name: string;
  region: string;
  lat: number;
  lon: number;
  zoom: number;
  pitch: number;
  bearing: number;
  recommendedLayer?: 'dark' | 'street' | 'satellite' | 'terrain';
}

export const WORLD_TELEPORT_PRESETS: WorldTeleportPreset[] = [
  {
    id: 'sf',
    name: 'San Francisco',
    region: 'California',
    lat: 37.7918,
    lon: -122.3982,
    zoom: 15.2,
    pitch: 58,
    bearing: -28,
    recommendedLayer: 'dark',
  },
  {
    id: 'nyc',
    name: 'Manhattan',
    region: 'New York',
    lat: 40.7484,
    lon: -73.9857,
    zoom: 15.6,
    pitch: 62,
    bearing: 26,
    recommendedLayer: 'dark',
  },
  {
    id: 'tokyo',
    name: 'Shinjuku',
    region: 'Tokyo',
    lat: 35.6895,
    lon: 139.6917,
    zoom: 15.5,
    pitch: 60,
    bearing: -18,
    recommendedLayer: 'dark',
  },
  {
    id: 'paris',
    name: 'Eiffel Tower',
    region: 'Paris',
    lat: 48.8584,
    lon: 2.2945,
    zoom: 15.5,
    pitch: 56,
    bearing: 34,
    recommendedLayer: 'street',
  },
  {
    id: 'dubai',
    name: 'Downtown',
    region: 'Dubai',
    lat: 25.1972,
    lon: 55.2744,
    zoom: 15.4,
    pitch: 62,
    bearing: -42,
    recommendedLayer: 'satellite',
  },
  {
    id: 'alps',
    name: 'Matterhorn',
    region: 'Swiss Alps',
    lat: 45.9766,
    lon: 7.6586,
    zoom: 13.4,
    pitch: 55,
    bearing: -12,
    recommendedLayer: 'terrain',
  },
];

const EARTH_RADIUS_M = 6371008.8;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function haversineMeters(a: [number, number], b: [number, number]): number {
  const dLat = toRad(b[0] - a[0]);
  const dLon = toRad(b[1] - a[1]);
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function computeBearingDegrees(a: [number, number], b: [number, number]): number {
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const dLon = toRad(b[1] - a[1]);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Generates a geodesic circle polygon in GeoJSON [lon, lat] format.
 */
export function buildGeodesicCircleRing(
  centerLat: number,
  centerLon: number,
  radiusMeters: number,
  segments = 72
): Array<[number, number]> {
  const angularDist = radiusMeters / EARTH_RADIUS_M;
  const lat1 = toRad(centerLat);
  const lon1 = toRad(centerLon);
  const coords: Array<[number, number]> = [];

  for (let i = 0; i <= segments; i++) {
    const bearing = (2 * Math.PI * i) / segments;
    const sinLat2 =
      Math.sin(lat1) * Math.cos(angularDist) +
      Math.cos(lat1) * Math.sin(angularDist) * Math.cos(bearing);
    const lat2 = Math.asin(Math.max(-1, Math.min(1, sinLat2)));
    const lon2 =
      lon1 +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDist) * Math.cos(lat1),
        Math.cos(angularDist) - Math.sin(lat1) * Math.sin(lat2)
      );
    coords.push([toDeg(lon2), toDeg(lat2)]);
  }
  return coords;
}

/**
 * Computes spherical polygon area in square meters using the shoelace spherical approximation.
 */
export function computePolygonAreaSqMeters(points: GeoPoint[]): number {
  if (points.length < 3) return 0;
  let total = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % n];
    total += toRad(p2.lon - p1.lon) * (2 + Math.sin(toRad(p1.lat)) + Math.sin(toRad(p2.lat)));
  }
  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

export function formatArea(sqMeters: number): string {
  if (!Number.isFinite(sqMeters) || sqMeters <= 0) return '0 m²';
  if (sqMeters < 10000) return `${Math.round(sqMeters).toLocaleString()} m²`;
  const sqKm = sqMeters / 1_000_000;
  const acres = sqMeters / 4046.8564224;
  if (sqKm < 1) return `${acres.toFixed(1)} acres (${sqKm.toFixed(3)} km²)`;
  return `${sqKm.toFixed(2)} km² (${Math.round(acres).toLocaleString()} ac)`;
}

/**
 * Precomputes cumulative distances along a [lat, lon] polyline for smooth interpolation.
 */
export function buildPathDistanceTable(coords: Array<[number, number]>): {
  cumulative: number[];
  totalMeters: number;
} {
  if (coords.length === 0) return { cumulative: [], totalMeters: 0 };
  const cumulative = [0];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    total += haversineMeters(coords[i - 1], coords[i]);
    cumulative.push(total);
  }
  return { cumulative, totalMeters: total };
}

/**
 * Samples interpolated [lat, lon] position and forward bearing at fraction [0..1] along a path.
 */
export function sampleAlongPath(
  coords: Array<[number, number]>,
  table: { cumulative: number[]; totalMeters: number },
  fraction: number
): { lat: number; lon: number; bearing: number; distanceMeters: number } {
  if (coords.length === 0) {
    return { lat: 0, lon: 0, bearing: 0, distanceMeters: 0 };
  }
  if (coords.length === 1 || table.totalMeters <= 0) {
    return { lat: coords[0][0], lon: coords[0][1], bearing: 0, distanceMeters: 0 };
  }
  const clamped = Math.max(0, Math.min(1, fraction));
  const targetDist = clamped * table.totalMeters;

  // Binary search segment
  let lo = 0;
  let hi = table.cumulative.length - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (table.cumulative[mid] <= targetDist) lo = mid;
    else hi = mid;
  }

  const segStartDist = table.cumulative[lo];
  const segEndDist = table.cumulative[hi];
  const segLen = Math.max(0.0001, segEndDist - segStartDist);
  const t = Math.max(0, Math.min(1, (targetDist - segStartDist) / segLen));

  const p1 = coords[lo];
  const p2 = coords[hi];
  const lat = p1[0] + (p2[0] - p1[0]) * t;
  const lon = p1[1] + (p2[1] - p1[1]) * t;

  // Look ahead slightly for smoother camera heading
  const lookAheadIdx = Math.min(coords.length - 1, hi + 2);
  const bearing = computeBearingDegrees([lat, lon], coords[lookAheadIdx]);

  return { lat, lon, bearing, distanceMeters: targetDist };
}

export type WeatherCategory = 'clear' | 'partly-cloudy' | 'cloudy' | 'fog' | 'rain' | 'snow' | 'storm';

export function describeWeatherCode(
  code: number,
  isDay: boolean
): { label: string; category: WeatherCategory } {
  if (code === 0) return { label: isDay ? 'Clear' : 'Clear Night', category: 'clear' };
  if (code === 1 || code === 2) return { label: 'Partly Cloudy', category: 'partly-cloudy' };
  if (code === 3) return { label: 'Overcast', category: 'cloudy' };
  if (code === 45 || code === 48) return { label: 'Fog', category: 'fog' };
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) {
    return { label: code >= 63 || code >= 81 ? 'Heavy Rain' : 'Rain', category: 'rain' };
  }
  if ([71, 73, 75, 77, 85, 86].includes(code)) return { label: 'Snow', category: 'snow' };
  if ([95, 96, 99].includes(code)) return { label: 'Thunderstorm', category: 'storm' };
  return { label: 'Fair', category: 'partly-cloudy' };
}

export function describeUsAqi(aqi: number | null): { label: string; toneClass: string } {
  if (aqi === null || !Number.isFinite(aqi)) {
    return { label: 'N/A', toneClass: 'text-[#8EA4BC]' };
  }
  if (aqi <= 50) return { label: 'Good', toneClass: 'text-emerald-400' };
  if (aqi <= 100) return { label: 'Moderate', toneClass: 'text-amber-300' };
  if (aqi <= 150) return { label: 'Sensitive', toneClass: 'text-orange-400' };
  return { label: 'Unhealthy', toneClass: 'text-rose-400' };
}

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildGpxExport(
  trackName: string,
  points: Array<{ lat: number; lon: number; label?: string }>
): string {
  const trkpts = points
    .map(
      (pt) =>
        `      <trkpt lat="${pt.lat.toFixed(6)}" lon="${pt.lon.toFixed(6)}">${
          pt.label ? `<name>${escapeXml(pt.label)}</name>` : ''
        }</trkpt>`
    )
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Spatial Maps Studio" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <trk>',
    `    <name>${escapeXml(trackName)}</name>`,
    '    <trkseg>',
    trkpts,
    '    </trkseg>',
    '  </trk>',
    '</gpx>',
  ].join('\n');
}

export function buildGeoJsonExport(
  name: string,
  points: Array<{ lat: number; lon: number; label?: string }>
): string {
  const featureCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name, pointCount: points.length },
        geometry: {
          type: 'LineString',
          coordinates: points.map((p) => [p.lon, p.lat]),
        },
      },
      ...points.map((p, idx) => ({
        type: 'Feature',
        properties: { index: idx + 1, label: p.label || `Point ${idx + 1}` },
        geometry: {
          type: 'Point',
          coordinates: [p.lon, p.lat],
        },
      })),
    ],
  };
  return JSON.stringify(featureCollection, null, 2);
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
