export type MapTileLayerKey = 'dark' | 'street' | 'satellite' | 'terrain';
export type MapTravelProfile = 'driving' | 'cycling' | 'walking';
export type MapNearbyCategory =
  | 'coffee'
  | 'food'
  | 'fuel'
  | 'park'
  | 'hospital'
  | 'hotel'
  | 'groceries';

export interface BridgeMapPlace {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  category?: string;
  openingHours?: string;
}

export interface BridgeRouteStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  name: string;
  maneuverType: string;
  maneuverModifier: string;
  location: [number, number];
}

export interface BridgeComputedRoute {
  profile: MapTravelProfile;
  distanceMeters: number;
  durationSeconds: number;
  geometry: Array<[number, number]>;
  legs: Array<{ distanceMeters: number; durationSeconds: number; summary: string }>;
  steps: BridgeRouteStep[];
}

export interface BridgeTrackedPoint {
  id: string;
  label: string;
  lat: number;
  lon: number;
}

export type MapsBridgeCommand =
  | {
      type: 'show_place';
      place: BridgeMapPlace;
      results?: BridgeMapPlace[];
      query?: string;
      zoom?: number;
    }
  | {
      type: 'show_route';
      waypoints: Array<{ label: string; lat: number; lon: number }>;
      profile: MapTravelProfile;
      route?: BridgeComputedRoute;
    }
  | {
      type: 'show_nearby';
      category: MapNearbyCategory;
      places: BridgeMapPlace[];
      center?: { lat: number; lon: number };
    }
  | {
      type: 'track_points';
      points: Array<{ label?: string; lat: number; lon: number }>;
      append?: boolean;
      clear?: boolean;
    }
  | {
      type: 'set_layer';
      layer: MapTileLayerKey;
    }
  | {
      type: 'fly_to';
      lat: number;
      lon: number;
      zoom?: number;
    };

export interface MapsStateSnapshot {
  center: { lat: number; lon: number; zoom: number };
  tileLayer: MapTileLayerKey;
  selectedPlace: BridgeMapPlace | null;
  routeSummary: {
    profile: MapTravelProfile;
    stops: string[];
    distanceMeters: number;
    durationSeconds: number;
  } | null;
  trackedPoints: BridgeTrackedPoint[];
  trackedTotalMeters: number;
}

type MapsCommandListener = (cmd: MapsBridgeCommand) => void;

const listeners = new Set<MapsCommandListener>();
let pendingCommands: MapsBridgeCommand[] = [];
let latestSnapshot: MapsStateSnapshot = {
  center: { lat: 37.7749, lon: -122.4194, zoom: 12 },
  tileLayer: 'dark',
  selectedPlace: null,
  routeSummary: null,
  trackedPoints: [],
  trackedTotalMeters: 0,
};

export function haversineDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function calculatePolylineDistanceMeters(
  points: Array<{ lat: number; lon: number }>
): { totalMeters: number; segmentMeters: number[] } {
  const segmentMeters: number[] = [];
  let totalMeters = 0;
  for (let i = 1; i < points.length; i++) {
    const seg = haversineDistanceMeters(
      points[i - 1].lat,
      points[i - 1].lon,
      points[i].lat,
      points[i].lon
    );
    segmentMeters.push(seg);
    totalMeters += seg;
  }
  return { totalMeters, segmentMeters };
}

export function dispatchMapsCommand(cmd: MapsBridgeCommand): void {
  if (listeners.size === 0) {
    pendingCommands.push(cmd);
    if (pendingCommands.length > 8) {
      pendingCommands = pendingCommands.slice(-8);
    }
    return;
  }
  for (const listener of listeners) {
    listener(cmd);
  }
}

export function subscribeMapsCommands(listener: MapsCommandListener): () => void {
  listeners.add(listener);
  if (pendingCommands.length > 0) {
    const queued = [...pendingCommands];
    pendingCommands = [];
    for (const cmd of queued) {
      listener(cmd);
    }
  }
  return () => {
    listeners.delete(listener);
  };
}

export function updateMapsStateSnapshot(partial: Partial<MapsStateSnapshot>): void {
  latestSnapshot = { ...latestSnapshot, ...partial };
}

export function getMapsStateSnapshot(): MapsStateSnapshot {
  return latestSnapshot;
}
