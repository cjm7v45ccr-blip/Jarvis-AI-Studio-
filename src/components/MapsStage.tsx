import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LngLatBounds,
  Map as MapLibreMap,
  Marker as MapLibreMarker,
  setWorkerUrl,
  type GeoJSONSource,
  type LngLatBoundsLike,
  type StyleSpecification,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

// Explicitly bind MapLibre's self-contained ESM Web Worker to our untouched
// Express vendor route so Vite dev transforms never inject browser-only client
// code into the worker thread.
setWorkerUrl('/vendor/maplibre-gl-worker.mjs');
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bike,
  Bookmark,
  BookmarkCheck,
  Building2,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Coffee,
  Compass,
  Copy,
  Crosshair,
  Download,
  ExternalLink,
  Footprints,
  Fuel,
  Globe,
  HeartPulse,
  Home,
  Hotel,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  MessageSquare,
  Minus,
  Mountain,
  Navigation,
  Pause,
  Play,
  Plus,
  Radar,
  Route,
  Ruler,
  Save,
  Search,
  ShoppingBag,
  Sun,
  Trash2,
  Trees,
  Undo2,
  Utensils,
  Wind,
  X,
} from 'lucide-react';
import { HUD_THEMES, type HudPersona } from '../engine/hudTheme';
import { dailyBriefingEngine } from '../engine/dailyBriefing';
import {
  calculatePolylineDistanceMeters,
  subscribeMapsCommands,
  updateMapsStateSnapshot,
  type BridgeTrackedPoint,
} from '../engine/mapsBridge';
import {
  WORLD_TELEPORT_PRESETS,
  buildGeoJsonExport,
  buildGeodesicCircleRing,
  buildGpxExport,
  buildPathDistanceTable,
  computePolygonAreaSqMeters,
  describeUsAqi,
  describeWeatherCode,
  downloadTextFile,
  formatArea,
  haversineMeters,
  sampleAlongPath,
  type WeatherCategory,
  type WorldTeleportPreset,
} from '../engine/mapGeoUtils';
import { ElevationProfileChart, type ElevationProfileData } from './ElevationProfileChart';

type TileLayerKey = 'dark' | 'street' | 'satellite' | 'terrain';
type TravelProfile = 'driving' | 'cycling' | 'walking';
type NearbyCategory = 'coffee' | 'food' | 'fuel' | 'park' | 'hospital' | 'hotel' | 'groceries';
type DockTab = 'explore' | 'route' | 'track';
type GeoJsonFeatureCollection = { type: 'FeatureCollection'; features: any[] };

interface MapPlace {
  id: string;
  name: string;
  displayName: string;
  lat: number;
  lon: number;
  category?: string;
  openingHours?: string;
}

interface RouteWaypoint {
  id: string;
  query: string;
  label: string;
  lat: number | null;
  lon: number | null;
}

interface RouteStep {
  instruction: string;
  distanceMeters: number;
  durationSeconds: number;
  name: string;
  maneuverType: string;
  maneuverModifier: string;
  location: [number, number];
}

interface ComputedRoute {
  profile: TravelProfile;
  summary?: string;
  distanceMeters: number;
  durationSeconds: number;
  geometry: Array<[number, number]>;
  legs: Array<{ distanceMeters: number; durationSeconds: number; summary: string }>;
  steps: RouteStep[];
}

interface LiveLocationIntel {
  tempC: number;
  feelsLikeC: number;
  humidity: number;
  weatherCode: number;
  isDay: boolean;
  cloudCover: number;
  windKmh: number;
  windDirDeg: number;
  elevationMeters: number | null;
  timezone: string;
  usAqi: number | null;
  pm25: number | null;
  uvIndex: number | null;
}

interface PlaceWikiDossier {
  title: string;
  description: string;
  extract: string;
  thumbnailUrl: string | null;
  articleUrl: string | null;
}

interface NearbyWikiLandmark {
  title: string;
  lat: number;
  lon: number;
  distMeters: number;
}

interface MapsStageProps {
  persona: HudPersona;
  onSaveTripToVault: (trip: {
    title: string;
    content: string;
    summary: string;
    tags: string[];
  }) => Promise<void> | void;
  onAskAboutPlace: (prompt: string) => void;
}

const SAVED_PINS_STORAGE_KEY = 'jarvis_osm_saved_pins_v1';

const LAYER_META: Record<
  TileLayerKey,
  { label: string; subtitle: string; maxZoom: number; supports3DBuildings: boolean }
> = {
  dark: {
    label: 'Obsidian 3D',
    subtitle: 'Vector + 3D buildings',
    maxZoom: 19,
    supports3DBuildings: true,
  },
  street: {
    label: 'Street 3D',
    subtitle: 'Daylight vector + 3D',
    maxZoom: 19,
    supports3DBuildings: true,
  },
  satellite: {
    label: 'Satellite',
    subtitle: 'Aerial imagery + labels',
    maxZoom: 19,
    supports3DBuildings: false,
  },
  terrain: {
    label: 'Terrain',
    subtitle: 'Topographic contours',
    maxZoom: 17,
    supports3DBuildings: false,
  },
};

const NEARBY_CATEGORIES: Array<{
  id: NearbyCategory;
  label: string;
  icon: typeof Coffee;
}> = [
  { id: 'coffee', label: 'Coffee', icon: Coffee },
  { id: 'food', label: 'Food', icon: Utensils },
  { id: 'fuel', label: 'Fuel / EV', icon: Fuel },
  { id: 'park', label: 'Parks', icon: Trees },
  { id: 'hospital', label: 'Medical', icon: HeartPulse },
  { id: 'hotel', label: 'Hotels', icon: Hotel },
  { id: 'groceries', label: 'Groceries', icon: ShoppingBag },
];

const RANGE_RING_OPTIONS = [
  { label: 'Off', meters: 0 },
  { label: '1 km', meters: 1000 },
  { label: '5 km', meters: 5000 },
  { label: '15 km', meters: 15000 },
  { label: '50 km', meters: 50000 },
];

const STOP_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function makeWaypointId(): string {
  return `wp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  const miles = meters / 1609.344;
  if (meters < 1000) return `${Math.round(meters)} m`;
  if (miles < 10) return `${miles.toFixed(1)} mi (${(meters / 1000).toFixed(1)} km)`;
  return `${Math.round(miles)} mi (${Math.round(meters / 1000)} km)`;
}

function formatShortDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '0 m';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 min';
  const totalMins = Math.max(1, Math.round(seconds / 60));
  if (totalMins < 60) return `${totalMins} min`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins > 0 ? `${hrs} hr ${mins} min` : `${hrs} hr`;
}

function loadSavedPins(): MapPlace[] {
  try {
    const raw = localStorage.getItem(SAVED_PINS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p) =>
        p &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        Number.isFinite(Number(p.lat)) &&
        Number.isFinite(Number(p.lon))
    );
  } catch {
    return [];
  }
}

function buildMapStyle(layer: TileLayerKey, satelliteLabels: boolean): string | StyleSpecification {
  if (layer === 'dark') return 'https://tiles.openfreemap.org/styles/dark';
  if (layer === 'street') return 'https://tiles.openfreemap.org/styles/liberty';
  if (layer === 'satellite') {
    const sources: StyleSpecification['sources'] = {
      'esri-satellite': {
        type: 'raster',
        tiles: ['/api/maps/tiles/satellite/{z}/{x}/{y}'],
        tileSize: 256,
        maxzoom: 19,
        attribution: 'Imagery &copy; Esri',
      },
    };
    const layers: StyleSpecification['layers'] = [
      {
        id: 'esri-satellite-layer',
        type: 'raster',
        source: 'esri-satellite',
      },
    ];
    if (satelliteLabels) {
      sources['esri-labels'] = {
        type: 'raster',
        tiles: ['/api/maps/tiles/labels/{z}/{x}/{y}'],
        tileSize: 256,
        maxzoom: 19,
      };
      layers.push({
        id: 'esri-labels-layer',
        type: 'raster',
        source: 'esri-labels',
        paint: { 'raster-opacity': 0.92 },
      });
    }
    return { version: 8, sources, layers };
  }
  return {
    version: 8,
    sources: {
      'topo-terrain': {
        type: 'raster',
        tiles: ['/api/maps/tiles/terrain/{z}/{x}/{y}'],
        tileSize: 256,
        maxzoom: 17,
        attribution: '&copy; OpenTopoMap &amp; OpenStreetMap contributors',
      },
    },
    layers: [
      {
        id: 'topo-terrain-layer',
        type: 'raster',
        source: 'topo-terrain',
      },
    ],
  };
}

function WeatherIcon({ category, className }: { category: WeatherCategory; className?: string }) {
  switch (category) {
    case 'clear':
      return <Sun className={className} />;
    case 'partly-cloudy':
      return <CloudSun className={className} />;
    case 'cloudy':
      return <Cloud className={className} />;
    case 'fog':
      return <CloudFog className={className} />;
    case 'rain':
      return <CloudRain className={className} />;
    case 'snow':
      return <CloudSnow className={className} />;
    case 'storm':
      return <CloudLightning className={className} />;
  }
}

function createPinDomElement(
  kind: 'selected' | 'nearby' | 'user' | 'step' | 'elev' | 'flyover',
  accentHex: string,
  tooltipText?: string
): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cursor = 'pointer';
  if (tooltipText) el.title = tooltipText;

  if (kind === 'user') {
    el.innerHTML = `<div style="position:relative;width:24px;height:24px;display:flex;align-items:center;justify-content:center;">
      <div style="position:absolute;inset:0;border-radius:9999px;background:${accentHex}38;border:2px solid #ffffff;box-shadow:0 0 18px ${accentHex};"></div>
      <div style="position:relative;width:9px;height:9px;border-radius:9999px;background:${accentHex};"></div>
    </div>`;
    return el;
  }
  if (kind === 'nearby') {
    el.innerHTML = `<div style="width:15px;height:15px;border-radius:9999px;background:#07101f;border:2.5px solid ${accentHex};box-shadow:0 2px 12px rgba(0,0,0,0.8),0 0 10px ${accentHex}66;transition:transform 0.15s ease;"></div>`;
    el.addEventListener('mouseenter', () => {
      el.style.transform = 'scale(1.25)';
    });
    el.addEventListener('mouseleave', () => {
      el.style.transform = 'scale(1)';
    });
    return el;
  }
  if (kind === 'step') {
    el.innerHTML = `<div style="width:18px;height:18px;border-radius:9999px;background:#f8fafc;border:3px solid ${accentHex};box-shadow:0 0 18px ${accentHex};"></div>`;
    return el;
  }
  if (kind === 'elev') {
    el.innerHTML = `<div style="width:14px;height:14px;border-radius:9999px;background:#ffffff;border:3px solid ${accentHex};box-shadow:0 0 16px ${accentHex};"></div>`;
    return el;
  }
  if (kind === 'flyover') {
    el.innerHTML = `<div style="width:32px;height:32px;border-radius:9999px;background:rgba(4,9,18,0.88);border:2px solid ${accentHex};display:flex;align-items:center;justify-content:center;box-shadow:0 0 22px ${accentHex};">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="${accentHex}" xmlns="http://www.w3.org/2000/svg"><path d="M12 2L20 20L12 16L4 20L12 2Z"/></svg>
    </div>`;
    return el;
  }
  el.innerHTML = `<svg width="30" height="38" viewBox="0 0 30 38" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 6px 14px rgba(0,0,0,0.85)) drop-shadow(0 0 10px ${accentHex}66);">
    <path d="M15 2C7.8 2 2 7.8 2 15C2 24.2 15 36 15 36C15 36 28 24.2 28 15C28 7.8 22.2 2 15 2Z" fill="#060d19" stroke="${accentHex}" stroke-width="2.4"/>
    <circle cx="15" cy="15" r="5.4" fill="${accentHex}"/>
  </svg>`;
  return el;
}

function createBadgeMarkerElement(
  label: string,
  accentHex: string,
  isEndpoint: boolean,
  tooltipText?: string
): HTMLDivElement {
  const el = document.createElement('div');
  el.style.cursor = 'pointer';
  if (tooltipText) el.title = tooltipText;
  const bg = isEndpoint ? accentHex : '#081222';
  const fg = isEndpoint ? '#04070d' : '#eef4fc';
  const border = isEndpoint ? '#04070d' : accentHex;
  const safe = label.slice(0, 3);
  el.innerHTML = `<div style="width:28px;height:28px;border-radius:9999px;background:${bg};color:${fg};border:2px solid ${border};font-family:'JetBrains Mono',monospace;font-size:11.5px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 0 14px ${accentHex}55,0 4px 14px rgba(0,0,0,0.85);">${safe}</div>`;
  return el;
}

function lerpAngleDeg(from: number, to: number, alpha: number): number {
  const diff = ((to - from + 540) % 360) - 180;
  return (from + diff * alpha + 360) % 360;
}

export function MapsStage({ persona, onSaveTripToVault, onAskAboutPlace }: MapsStageProps) {
  const accentHex = HUD_THEMES[persona]?.accent ?? '#38BDF8';
  const personaLabel = HUD_THEMES[persona]?.label ?? 'J.A.R.V.I.S.';

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<MapLibreMarker[]>([]);
  const userMarkerRef = useRef<MapLibreMarker | null>(null);
  const stepMarkerRef = useRef<MapLibreMarker | null>(null);
  const elevHoverMarkerRef = useRef<MapLibreMarker | null>(null);
  const flyoverMarkerRef = useRef<MapLibreMarker | null>(null);
  const styleAppliedRef = useRef<string>('');

  const [mapReady, setMapReady] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [dockTab, setDockTab] = useState<DockTab>('explore');
  const [tileLayer, setTileLayer] = useState<TileLayerKey>('dark');
  const [satelliteLabels, setSatelliteLabels] = useState(true);
  const [buildings3D, setBuildings3D] = useState(true);
  const [globeMode, setGlobeMode] = useState(false);
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);

  const initialSavedCoords = useMemo(() => dailyBriefingEngine.getCoords(), []);
  const [settingsHome, setSettingsHome] = useState<{
    label: string;
    lat: number;
    lon: number;
  } | null>(() => initialSavedCoords);

  const [mapCenter, setMapCenter] = useState<{
    lat: number;
    lon: number;
    zoom: number;
    pitch: number;
    bearing: number;
  }>(() => ({
    lat: initialSavedCoords?.lat ?? 37.7918,
    lon: initialSavedCoords?.lon ?? -122.3982,
    zoom: initialSavedCoords ? 13.4 : 14.6,
    pitch: 50,
    bearing: -16,
  }));

  // Search & Instant Autocomplete
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [autocompleteResults, setAutocompleteResults] = useState<MapPlace[]>([]);
  const [autocompleteOpen, setAutocompleteOpen] = useState(false);
  const [searchResults, setSearchResults] = useState<MapPlace[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<MapPlace | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);
  const [copiedCoords, setCopiedCoords] = useState(false);

  // Place Wikipedia Dossier & Tactical Range Ring
  const [wikiDossier, setWikiDossier] = useState<PlaceWikiDossier | null>(null);
  const [wikiLandmarks, setWikiLandmarks] = useState<NearbyWikiLandmark[]>([]);
  const [wikiLoading, setWikiLoading] = useState(false);
  const [wikiThumbFailed, setWikiThumbFailed] = useState(false);
  const [rangeRingMeters, setRangeRingMeters] = useState<number>(0);

  // Live Environmental Intelligence (Weather + AQI + Elevation)
  const [liveIntel, setLiveIntel] = useState<LiveLocationIntel | null>(null);
  const [useFahrenheit, setUseFahrenheit] = useState(true);

  // Nearby POIs state
  const [activeCategory, setActiveCategory] = useState<NearbyCategory | null>(null);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyPlaces, setNearbyPlaces] = useState<MapPlace[]>([]);

  // Saved pins
  const [savedPins, setSavedPins] = useState<MapPlace[]>(() => loadSavedPins());

  // Route planner state + alternatives
  const [profile, setProfile] = useState<TravelProfile>('driving');
  const [waypoints, setWaypoints] = useState<RouteWaypoint[]>([
    { id: makeWaypointId(), query: '', label: '', lat: null, lon: null },
    { id: makeWaypointId(), query: '', label: '', lat: null, lon: null },
  ]);
  const [pickingWaypointId, setPickingWaypointId] = useState<string | null>(null);
  const [activeWaypointSearchId, setActiveWaypointSearchId] = useState<string | null>(null);
  const [waypointSuggestions, setWaypointSuggestions] = useState<MapPlace[]>([]);
  const [waypointSearching, setWaypointSearching] = useState(false);

  const [routeLoading, setRouteLoading] = useState(false);
  const [routeAlternatives, setRouteAlternatives] = useState<ComputedRoute[]>([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [activeStepIndex, setActiveStepIndex] = useState<number | null>(null);
  const [tripSavedFlash, setTripSavedFlash] = useState(false);

  const computedRoute: ComputedRoute | null = useMemo(() => {
    if (routeAlternatives.length === 0) return null;
    return routeAlternatives[selectedRouteIndex] ?? routeAlternatives[0] ?? null;
  }, [routeAlternatives, selectedRouteIndex]);

  // 3D Route Flyover Simulator
  const [flyoverActive, setFlyoverActive] = useState(false);
  const [flyoverPlaying, setFlyoverPlaying] = useState(false);
  const [flyoverSpeed, setFlyoverSpeed] = useState<1 | 2 | 5>(2);
  const [flyoverProgress, setFlyoverProgress] = useState(0);
  const flyoverProgressRef = useRef(0);
  const flyoverBearingRef = useRef(0);
  const flyoverRafRef = useRef<number | null>(null);

  // Route & Track Elevation Profile
  const [routeElevation, setRouteElevation] = useState<ElevationProfileData | null>(null);
  const [trackElevation, setTrackElevation] = useState<ElevationProfileData | null>(null);
  const [elevHoverPoint, setElevHoverPoint] = useState<{
    lat: number;
    lon: number;
    elevationMeters: number;
  } | null>(null);

  // Route tracking & area measurement
  const [trackedPoints, setTrackedPoints] = useState<BridgeTrackedPoint[]>([]);
  const [isTrackingActive, setIsTrackingActive] = useState(true);
  const [showAreaPolygon, setShowAreaPolygon] = useState(true);
  const [trackSavedFlash, setTrackSavedFlash] = useState(false);

  // User GPS & status banner
  const [userLocation, setUserLocation] = useState<{ lat: number; lon: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const pickingWaypointIdRef = useRef<string | null>(null);
  pickingWaypointIdRef.current = pickingWaypointId;
  const dockTabRef = useRef<DockTab>(dockTab);
  dockTabRef.current = dockTab;
  const isTrackingActiveRef = useRef<boolean>(isTrackingActive);
  isTrackingActiveRef.current = isTrackingActive;
  const flyoverActiveRef = useRef<boolean>(flyoverActive);
  flyoverActiveRef.current = flyoverActive;

  // Ref for syncing GeoJSON overlays on style reload
  const overlayStateRef = useRef<{
    routeAlternatives: ComputedRoute[];
    selectedRouteIndex: number;
    trackedPoints: BridgeTrackedPoint[];
    showAreaPolygon: boolean;
    selectedPlace: MapPlace | null;
    rangeRingMeters: number;
    accentHex: string;
    tileLayer: TileLayerKey;
    buildings3D: boolean;
    globeMode: boolean;
  }>({
    routeAlternatives: [],
    selectedRouteIndex: 0,
    trackedPoints: [],
    showAreaPolygon: true,
    selectedPlace: null,
    rangeRingMeters: 0,
    accentHex,
    tileLayer,
    buildings3D,
    globeMode,
  });

  overlayStateRef.current = {
    routeAlternatives,
    selectedRouteIndex,
    trackedPoints,
    showAreaPolygon,
    selectedPlace,
    rangeRingMeters,
    accentHex,
    tileLayer,
    buildings3D,
    globeMode,
  };

  const trackedMetrics = useMemo(
    () => calculatePolylineDistanceMeters(trackedPoints),
    [trackedPoints]
  );

  const trackedAreaSqMeters = useMemo(
    () => (trackedPoints.length >= 3 ? computePolygonAreaSqMeters(trackedPoints) : 0),
    [trackedPoints]
  );

  const activeRouteDistTable = useMemo(
    () => buildPathDistanceTable(computedRoute?.geometry ?? []),
    [computedRoute?.geometry]
  );

  useEffect(() => {
    try {
      localStorage.setItem(SAVED_PINS_STORAGE_KEY, JSON.stringify(savedPins));
    } catch {
      // ignore storage quota errors
    }
  }, [savedPins]);

  const showTransientError = useCallback((msg: string) => {
    setStatusMessage(msg);
  }, []);

  useEffect(() => {
    if (!statusMessage) return;
    const t = window.setTimeout(() => setStatusMessage(null), 5000);
    return () => window.clearTimeout(t);
  }, [statusMessage]);

  const reverseGeocodePoint = useCallback(async (lat: number, lon: number): Promise<MapPlace> => {
    try {
      const resp = await fetch(`/api/maps/reverse?lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`);
      const data = await resp.json();
      if (resp.ok && data.ok && data.place) {
        return {
          id: `pin_${lat.toFixed(5)}_${lon.toFixed(5)}`,
          name: String(data.place.name || 'Dropped Pin'),
          displayName: String(data.place.displayName || `${lat.toFixed(5)}, ${lon.toFixed(5)}`),
          lat,
          lon,
        };
      }
    } catch {
      // fallback to coordinates
    }
    return {
      id: `pin_${lat.toFixed(5)}_${lon.toFixed(5)}`,
      name: `${lat.toFixed(4)}, ${lon.toFixed(4)}`,
      displayName: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
      lat,
      lon,
    };
  }, []);

  // Build GeoJSON feature collections for vector map overlays
  const syncGeoJsonOverlays = useCallback((map: MapLibreMap) => {
    if (!map.isStyleLoaded()) return;
    const st = overlayStateRef.current;

    // 1. Globe Projection & Atmospheric Sky
    try {
      map.setProjection({ type: st.globeMode ? 'globe' : 'mercator' });
    } catch {
      // ignore if unsupported
    }
    try {
      if (st.tileLayer === 'dark' || st.globeMode) {
        map.setSky({
          'sky-color': '#050b16',
          'horizon-color': '#0e1d36',
          'fog-color': '#060d1b',
          'sky-horizon-blend': 0.55,
          'horizon-fog-blend': 0.65,
          'fog-ground-blend': 0.5,
        } as any);
      } else {
        map.setSky({
          'sky-color': '#88b4e6',
          'horizon-color': '#d8e9fa',
          'fog-color': '#cfdced',
          'sky-horizon-blend': 0.45,
          'horizon-fog-blend': 0.5,
          'fog-ground-blend': 0.3,
        } as any);
      }
    } catch {
      // ignore if sky not supported in current style
    }

    // 2. Real 3D Extruded Buildings (on OpenFreeMap dark & street vector styles)
    const hasOpenMapTiles = Boolean(map.getSource('openmaptiles'));
    if (hasOpenMapTiles) {
      const styleLayers = map.getStyle()?.layers ?? [];
      const firstSymbolLayerId = styleLayers.find((l) => l.type === 'symbol')?.id;
      const existing3d = map.getLayer('jarvis-3d-buildings');

      if (st.buildings3D && LAYER_META[st.tileLayer].supports3DBuildings) {
        const isDark = st.tileLayer === 'dark';
        const colorExpr: any = isDark
          ? [
              'interpolate',
              ['linear'],
              ['coalesce', ['get', 'render_height'], 12],
              0,
              '#0d1729',
              40,
              '#142540',
              110,
              '#1f385c',
              260,
              st.accentHex,
            ]
          : [
              'interpolate',
              ['linear'],
              ['coalesce', ['get', 'render_height'], 12],
              0,
              '#d3dde8',
              60,
              '#9fb1c4',
              180,
              '#6d8299',
            ];

        if (!existing3d) {
          try {
            map.addLayer(
              {
                id: 'jarvis-3d-buildings',
                source: 'openmaptiles',
                'source-layer': 'building',
                type: 'fill-extrusion',
                minzoom: 13,
                filter: ['!=', ['get', 'hide_3d'], true],
                paint: {
                  'fill-extrusion-color': colorExpr,
                  'fill-extrusion-height': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    13,
                    0,
                    13.8,
                    ['coalesce', ['get', 'render_height'], 10],
                  ],
                  'fill-extrusion-base': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    13,
                    0,
                    13.8,
                    ['coalesce', ['get', 'render_min_height'], 0],
                  ],
                  'fill-extrusion-opacity': isDark ? 0.88 : 0.78,
                },
              },
              firstSymbolLayerId
            );
          } catch {
            // ignore layer insertion edge cases
          }
        } else {
          map.setPaintProperty('jarvis-3d-buildings', 'fill-extrusion-color', colorExpr);
          map.setLayoutProperty('jarvis-3d-buildings', 'visibility', 'visible');
        }
      } else if (existing3d) {
        map.setLayoutProperty('jarvis-3d-buildings', 'visibility', 'none');
      }
    }

    // 3. Tactical Range Ring GeoJSON
    const ringFeatures: any[] = [];
    if (st.selectedPlace && st.rangeRingMeters > 0) {
      const ringCoords = buildGeodesicCircleRing(
        st.selectedPlace.lat,
        st.selectedPlace.lon,
        st.rangeRingMeters,
        80
      );
      ringFeatures.push({
        type: 'Feature',
        properties: { radius: st.rangeRingMeters },
        geometry: { type: 'Polygon', coordinates: [ringCoords] },
      });
    }
    const ringFc: GeoJsonFeatureCollection = { type: 'FeatureCollection', features: ringFeatures };
    if (!map.getSource('jarvis-range-ring-src')) {
      map.addSource('jarvis-range-ring-src', { type: 'geojson', data: ringFc as any });
      map.addLayer({
        id: 'jarvis-range-ring-fill',
        type: 'fill',
        source: 'jarvis-range-ring-src',
        paint: { 'fill-color': st.accentHex, 'fill-opacity': 0.08 },
      });
      map.addLayer({
        id: 'jarvis-range-ring-stroke',
        type: 'line',
        source: 'jarvis-range-ring-src',
        paint: {
          'line-color': st.accentHex,
          'line-width': 2,
          'line-opacity': 0.8,
          'line-dasharray': [3, 2],
        },
      });
    } else {
      (map.getSource('jarvis-range-ring-src') as GeoJSONSource).setData(ringFc as any);
      map.setPaintProperty('jarvis-range-ring-fill', 'fill-color', st.accentHex);
      map.setPaintProperty('jarvis-range-ring-stroke', 'line-color', st.accentHex);
    }

    // 4. Alternative Routes GeoJSON (clickable!)
    const altFeatures: any[] = [];
    st.routeAlternatives.forEach((r, idx) => {
      if (idx === st.selectedRouteIndex || r.geometry.length < 2) return;
      altFeatures.push({
        type: 'Feature',
        properties: { routeIndex: idx },
        geometry: {
          type: 'LineString',
          coordinates: r.geometry.map(([lat, lon]) => [lon, lat]),
        },
      });
    });
    const altFc: GeoJsonFeatureCollection = { type: 'FeatureCollection', features: altFeatures };
    if (!map.getSource('jarvis-alt-routes-src')) {
      map.addSource('jarvis-alt-routes-src', { type: 'geojson', data: altFc as any });
      map.addLayer({
        id: 'jarvis-alt-routes-line',
        type: 'line',
        source: 'jarvis-alt-routes-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#94a3b8',
          'line-width': 5,
          'line-opacity': 0.48,
          'line-dasharray': [2, 1.5],
        },
      });
    } else {
      (map.getSource('jarvis-alt-routes-src') as GeoJSONSource).setData(altFc as any);
    }

    // 5. Primary Active Route GeoJSON (glow + core + bright ribbon)
    const activeRoute = st.routeAlternatives[st.selectedRouteIndex] ?? st.routeAlternatives[0];
    const routeFc: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features:
        activeRoute && activeRoute.geometry.length >= 2
          ? [
              {
                type: 'Feature',
                properties: { profile: activeRoute.profile },
                geometry: {
                  type: 'LineString',
                  coordinates: activeRoute.geometry.map(([lat, lon]) => [lon, lat]),
                },
              },
            ]
          : [],
    };
    const isWalking = activeRoute?.profile === 'walking';
    if (!map.getSource('jarvis-active-route-src')) {
      map.addSource('jarvis-active-route-src', { type: 'geojson', data: routeFc as any });
      map.addLayer({
        id: 'jarvis-active-route-glow',
        type: 'line',
        source: 'jarvis-active-route-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': st.accentHex,
          'line-width': 13,
          'line-opacity': 0.24,
          'line-blur': 4,
        },
      });
      map.addLayer({
        id: 'jarvis-active-route-core',
        type: 'line',
        source: 'jarvis-active-route-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': st.accentHex,
          'line-width': 4.8,
          'line-opacity': 0.96,
        },
      });
      map.addLayer({
        id: 'jarvis-active-route-highlight',
        type: 'line',
        source: 'jarvis-active-route-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#ffffff',
          'line-width': 1.5,
          'line-opacity': 0.72,
          'line-dasharray': isWalking ? [2, 3] : [1, 0],
        },
      });
    } else {
      (map.getSource('jarvis-active-route-src') as GeoJSONSource).setData(routeFc as any);
      map.setPaintProperty('jarvis-active-route-glow', 'line-color', st.accentHex);
      map.setPaintProperty('jarvis-active-route-core', 'line-color', st.accentHex);
      map.setPaintProperty(
        'jarvis-active-route-highlight',
        'line-dasharray',
        isWalking ? [2, 3] : [1, 0]
      );
    }

    // 6. Tracked Measurement Path + Area Polygon Fill
    const trackCoords = st.trackedPoints.map((pt) => [pt.lon, pt.lat]);
    const trackLineFc: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features:
        trackCoords.length >= 2
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: { type: 'LineString', coordinates: trackCoords },
              },
            ]
          : [],
    };
    const trackPolyFc: GeoJsonFeatureCollection = {
      type: 'FeatureCollection',
      features:
        st.showAreaPolygon && trackCoords.length >= 3
          ? [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'Polygon',
                  coordinates: [[...trackCoords, trackCoords[0]]],
                },
              },
            ]
          : [],
    };

    if (!map.getSource('jarvis-track-poly-src')) {
      map.addSource('jarvis-track-poly-src', { type: 'geojson', data: trackPolyFc as any });
      map.addLayer({
        id: 'jarvis-track-poly-fill',
        type: 'fill',
        source: 'jarvis-track-poly-src',
        paint: { 'fill-color': st.accentHex, 'fill-opacity': 0.14 },
      });
    } else {
      (map.getSource('jarvis-track-poly-src') as GeoJSONSource).setData(trackPolyFc as any);
      map.setPaintProperty('jarvis-track-poly-fill', 'fill-color', st.accentHex);
    }

    if (!map.getSource('jarvis-track-line-src')) {
      map.addSource('jarvis-track-line-src', { type: 'geojson', data: trackLineFc as any });
      map.addLayer({
        id: 'jarvis-track-line-glow',
        type: 'line',
        source: 'jarvis-track-line-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': st.accentHex,
          'line-width': 9,
          'line-opacity': 0.24,
          'line-blur': 3,
        },
      });
      map.addLayer({
        id: 'jarvis-track-line-dash',
        type: 'line',
        source: 'jarvis-track-line-src',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': '#f8fafc',
          'line-width': 3,
          'line-opacity': 0.94,
          'line-dasharray': [2.5, 2],
        },
      });
    } else {
      (map.getSource('jarvis-track-line-src') as GeoJSONSource).setData(trackLineFc as any);
      map.setPaintProperty('jarvis-track-line-glow', 'line-color', st.accentHex);
    }
  }, []);

  // Initialize MapLibre GL 3D WebGL Map
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;

    const initialStyleKey = 'dark:1';
    styleAppliedRef.current = initialStyleKey;

    let map: MapLibreMap;
    try {
      const startCoords = dailyBriefingEngine.getCoords();
      map = new MapLibreMap({
        container: el,
        style: buildMapStyle('dark', true),
        center: [startCoords?.lon ?? -122.3982, startCoords?.lat ?? 37.7918],
        zoom: startCoords ? 13.4 : 14.6,
        pitch: 50,
        bearing: -16,
        minZoom: 1.5,
        maxZoom: 19,
        maxPitch: 72,
        attributionControl: { compact: true },
      });
    } catch {
      showTransientError('WebGL 3D map context could not initialize in this browser.');
      return;
    }

    mapRef.current = map;

    const onStyleLoad = () => {
      syncGeoJsonOverlays(map);
      setMapReady(true);
    };

    const syncCameraState = () => {
      const c = map.getCenter().wrap();
      setMapCenter({
        lat: c.lat,
        lon: c.lng,
        zoom: map.getZoom(),
        pitch: map.getPitch(),
        bearing: map.getBearing(),
      });
    };

    map.on('style.load', onStyleLoad);
    map.on('load', onStyleLoad);
    map.on('moveend', syncCameraState);
    map.on('error', () => {
      // Absorb transient tile/network errors so Maps never breaks the host app
    });
    map.on('rotate', () => {
      setMapCenter((prev) => ({ ...prev, bearing: map.getBearing() }));
    });
    map.on('pitch', () => {
      setMapCenter((prev) => ({ ...prev, pitch: map.getPitch() }));
    });

    // Click alternative route directly on the 3D map to switch to it
    map.on('click', 'jarvis-alt-routes-line', (e) => {
      const feat = e.features?.[0];
      const idx = Number(feat?.properties?.routeIndex);
      if (Number.isInteger(idx) && idx >= 0) {
        setSelectedRouteIndex(idx);
        setActiveStepIndex(null);
      }
    });
    map.on('mouseenter', 'jarvis-alt-routes-line', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'jarvis-alt-routes-line', () => {
      map.getCanvas().style.cursor = '';
    });

    map.on('click', async (e) => {
      if (flyoverActiveRef.current) return;
      // Ignore if clicking directly on an alternative route line
      const altHits = map.getLayer('jarvis-alt-routes-line')
        ? map.queryRenderedFeatures(e.point, { layers: ['jarvis-alt-routes-line'] })
        : [];
      if (altHits.length > 0) return;

      const lat = e.lngLat.lat;
      const lon = e.lngLat.lng;

      const targetWpId = pickingWaypointIdRef.current;
      if (targetWpId) {
        setPickingWaypointId(null);
        setReverseLoading(true);
        const place = await reverseGeocodePoint(lat, lon);
        setReverseLoading(false);
        setWaypoints((prev) =>
          prev.map((wp) =>
            wp.id === targetWpId
              ? { ...wp, query: place.name, label: place.name, lat: place.lat, lon: place.lon }
              : wp
          )
        );
        return;
      }

      if (dockTabRef.current === 'track' && isTrackingActiveRef.current) {
        const pointId = `trk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        const fallbackLabel = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
        setTrackedPoints((prev) => [...prev, { id: pointId, label: fallbackLabel, lat, lon }]);
        void reverseGeocodePoint(lat, lon).then((place) => {
          setTrackedPoints((prev) =>
            prev.map((pt) => (pt.id === pointId ? { ...pt, label: place.name } : pt))
          );
        });
        return;
      }

      setReverseLoading(true);
      const place = await reverseGeocodePoint(lat, lon);
      setReverseLoading(false);
      setSelectedPlace(place);
    });

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(el);

    return () => {
      resizeObserver.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      userMarkerRef.current?.remove();
      stepMarkerRef.current?.remove();
      elevHoverMarkerRef.current?.remove();
      flyoverMarkerRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [reverseGeocodePoint, showTransientError, syncGeoJsonOverlays]);

  // Swap MapLibre style cleanly when layer or satellite labels toggle
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const styleKey = `${tileLayer}:${satelliteLabels ? '1' : '0'}`;
    if (styleAppliedRef.current === styleKey) return;
    styleAppliedRef.current = styleKey;
    map.setStyle(buildMapStyle(tileLayer, satelliteLabels));
  }, [tileLayer, satelliteLabels]);

  // Re-sync GeoJSON layers, 3D buildings, globe mode, and accent colors live
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    syncGeoJsonOverlays(map);
  }, [
    mapReady,
    routeAlternatives,
    selectedRouteIndex,
    trackedPoints,
    showAreaPolygon,
    selectedPlace,
    rangeRingMeters,
    accentHex,
    buildings3D,
    globeMode,
    tileLayer,
    syncGeoJsonOverlays,
  ]);

  // Render DOM markers (nearby POIs, selected pin, route stops, tracked points)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];
    const created: MapLibreMarker[] = [];

    for (const poi of nearbyPlaces) {
      const el = createPinDomElement('nearby', accentHex, `${poi.name} — ${poi.displayName}`);
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setSelectedPlace(poi);
        setDockOpen(true);
        setDockTab('explore');
      });
      const marker = new MapLibreMarker({ element: el, anchor: 'center' })
        .setLngLat([poi.lon, poi.lat])
        .addTo(map);
      created.push(marker);
    }

    if (selectedPlace) {
      const el = createPinDomElement('selected', accentHex, selectedPlace.name);
      const marker = new MapLibreMarker({ element: el, anchor: 'bottom' })
        .setLngLat([selectedPlace.lon, selectedPlace.lat])
        .addTo(map);
      created.push(marker);
    }

    const resolved = waypoints.filter((w) => w.lat !== null && w.lon !== null);
    waypoints.forEach((wp, idx) => {
      if (wp.lat === null || wp.lon === null) return;
      const letter = STOP_LETTERS[idx] ?? String(idx + 1);
      const isEndpoint = idx === 0 || idx === waypoints.length - 1 || resolved.length <= 2;
      const el = createBadgeMarkerElement(
        letter,
        accentHex,
        isEndpoint,
        `Stop ${letter}: ${wp.label || wp.query}`
      );
      const marker = new MapLibreMarker({ element: el, anchor: 'center' })
        .setLngLat([wp.lon, wp.lat])
        .addTo(map);
      created.push(marker);
    });

    trackedPoints.forEach((pt, idx) => {
      const isEndpoint = idx === 0 || idx === trackedPoints.length - 1;
      const el = createBadgeMarkerElement(
        String(idx + 1),
        accentHex,
        isEndpoint,
        `Point ${idx + 1}: ${pt.label}`
      );
      const marker = new MapLibreMarker({ element: el, anchor: 'center' })
        .setLngLat([pt.lon, pt.lat])
        .addTo(map);
      created.push(marker);
    });

    markersRef.current = created;
  }, [nearbyPlaces, selectedPlace, waypoints, trackedPoints, accentHex, mapReady]);

  // Render User GPS Marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    userMarkerRef.current?.remove();
    userMarkerRef.current = null;
    if (!userLocation) return;
    const el = createPinDomElement('user', accentHex, 'Your GPS Location');
    userMarkerRef.current = new MapLibreMarker({ element: el, anchor: 'center' })
      .setLngLat([userLocation.lon, userLocation.lat])
      .addTo(map);
  }, [userLocation, accentHex, mapReady]);

  // Render Active Step Marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    stepMarkerRef.current?.remove();
    stepMarkerRef.current = null;
    if (activeStepIndex === null || !computedRoute) return;
    const step = computedRoute.steps[activeStepIndex];
    if (!step) return;
    const el = createPinDomElement('step', accentHex, step.instruction);
    stepMarkerRef.current = new MapLibreMarker({ element: el, anchor: 'center' })
      .setLngLat([step.location[1], step.location[0]])
      .addTo(map);
  }, [activeStepIndex, computedRoute, accentHex, mapReady]);

  // Render Elevation Profile Hover Marker
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    elevHoverMarkerRef.current?.remove();
    elevHoverMarkerRef.current = null;
    if (!elevHoverPoint) return;
    const el = createPinDomElement('elev', accentHex, `${elevHoverPoint.elevationMeters} m`);
    elevHoverMarkerRef.current = new MapLibreMarker({ element: el, anchor: 'center' })
      .setLngLat([elevHoverPoint.lon, elevHoverPoint.lat])
      .addTo(map);
  }, [elevHoverPoint, accentHex, mapReady]);

  // Debounced Live Weather + AQI + Elevation Telemetry for selected place or viewport center
  const intelTargetLat = selectedPlace ? selectedPlace.lat : mapCenter.lat;
  const intelTargetLon = selectedPlace ? selectedPlace.lon : mapCenter.lon;
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch(`/api/maps/intel?lat=${intelTargetLat.toFixed(3)}&lon=${intelTargetLon.toFixed(3)}`)
        .then((r) => r.json())
        .then((data) => {
          if (!cancelled && data?.ok && data.intel) {
            setLiveIntel(data.intel as LiveLocationIntel);
          }
        })
        .catch(() => {
          // keep previous intel silently
        });
    }, 550);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [intelTargetLat, intelTargetLon]);

  // Automatic Wikipedia Landmark Dossier when a place is selected
  useEffect(() => {
    if (!selectedPlace) {
      setWikiDossier(null);
      setWikiLandmarks([]);
      setWikiLoading(false);
      return;
    }
    let cancelled = false;
    setWikiLoading(true);
    setWikiThumbFailed(false);
    void fetch(
      `/api/maps/wiki?lat=${selectedPlace.lat.toFixed(5)}&lon=${selectedPlace.lon.toFixed(5)}&title=${encodeURIComponent(selectedPlace.name)}`
    )
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (data?.ok) {
          setWikiDossier((data.dossier as PlaceWikiDossier) ?? null);
          setWikiLandmarks(Array.isArray(data.nearbyLandmarks) ? data.nearbyLandmarks : []);
        } else {
          setWikiDossier(null);
          setWikiLandmarks([]);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWikiDossier(null);
          setWikiLandmarks([]);
        }
      })
      .finally(() => {
        if (!cancelled) setWikiLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPlace]);

  // Live debounced Explore Search Autocomplete
  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setAutocompleteResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch(
        `/api/maps/autocomplete?q=${encodeURIComponent(q)}&limit=6&lat=${mapCenter.lat.toFixed(3)}&lon=${mapCenter.lon.toFixed(3)}`
      )
        .then((r) => r.json())
        .then((data) => {
          if (!cancelled && data?.ok && Array.isArray(data.results)) {
            setAutocompleteResults(data.results as MapPlace[]);
          }
        })
        .catch(() => {
          // ignore live suggestion transient failure
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, mapCenter.lat, mapCenter.lon]);

  // Fetch Elevation Profile for active computed route
  useEffect(() => {
    if (!computedRoute || computedRoute.geometry.length < 2) {
      setRouteElevation(null);
      return;
    }
    let cancelled = false;
    void fetch('/api/maps/elevation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ points: computedRoute.geometry }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled && data?.ok && data.profile) {
          setRouteElevation(data.profile as ElevationProfileData);
        }
      })
      .catch(() => {
        if (!cancelled) setRouteElevation(null);
      });
    return () => {
      cancelled = true;
    };
  }, [computedRoute]);

  // Fetch Elevation Profile for tracked path
  useEffect(() => {
    if (trackedPoints.length < 2) {
      setTrackElevation(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void fetch('/api/maps/elevation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ points: trackedPoints.map((p) => [p.lat, p.lon]) }),
      })
        .then((r) => r.json())
        .then((data) => {
          if (!cancelled && data?.ok && data.profile) {
            setTrackElevation(data.profile as ElevationProfileData);
          }
        })
        .catch(() => {
          if (!cancelled) setTrackElevation(null);
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trackedPoints]);

  // Camera Helpers
  const flyToPlace = useCallback(
    (
      lat: number,
      lon: number,
      zoom = 15.2,
      opts?: { pitch?: number; bearing?: number; duration?: number }
    ) => {
      const map = mapRef.current;
      if (!map) return;
      map.flyTo({
        center: [lon, lat],
        zoom,
        pitch: opts?.pitch ?? map.getPitch(),
        bearing: opts?.bearing ?? map.getBearing(),
        duration: opts?.duration ?? 1100,
        essential: true,
      });
    },
    []
  );

  const fitBoundsCoords = useCallback(
    (latLonPoints: Array<[number, number]>, maxZoom = 16) => {
      const map = mapRef.current;
      if (!map || latLonPoints.length === 0) return;
      if (latLonPoints.length === 1) {
        flyToPlace(latLonPoints[0][0], latLonPoints[0][1], Math.min(15, maxZoom));
        return;
      }
      const bounds = new LngLatBounds();
      for (const [lat, lon] of latLonPoints) {
        bounds.extend([lon, lat]);
      }
      map.fitBounds(bounds as LngLatBoundsLike, {
        padding: {
          top: 90,
          bottom: 80,
          left: dockOpen ? 410 : 64,
          right: 84,
        },
        maxZoom,
        duration: 950,
      });
    },
    [dockOpen, flyToPlace]
  );

  const handleTeleport = useCallback(
    (preset: WorldTeleportPreset) => {
      setFlyoverActive(false);
      setFlyoverPlaying(false);
      if (preset.recommendedLayer && preset.recommendedLayer !== tileLayer) {
        setTileLayer(preset.recommendedLayer);
      }
      const place: MapPlace = {
        id: `tp_${preset.id}`,
        name: preset.name,
        displayName: `${preset.name}, ${preset.region}`,
        lat: preset.lat,
        lon: preset.lon,
      };
      setSelectedPlace(place);
      flyToPlace(preset.lat, preset.lon, preset.zoom, {
        pitch: preset.pitch,
        bearing: preset.bearing,
        duration: 1650,
      });
    },
    [flyToPlace, tileLayer]
  );

  // 3D Route Flyover Simulator loop
  const updateFlyoverCameraAndMarker = useCallback(
    (progressVal: number, snap = false) => {
      const map = mapRef.current;
      if (!map || !computedRoute || computedRoute.geometry.length < 2) return;
      const sample = sampleAlongPath(computedRoute.geometry, activeRouteDistTable, progressVal);

      if (!flyoverMarkerRef.current) {
        const el = createPinDomElement('flyover', accentHex, '3D Flyover Beacon');
        flyoverMarkerRef.current = new MapLibreMarker({
          element: el,
          anchor: 'center',
          rotationAlignment: 'map',
        })
          .setLngLat([sample.lon, sample.lat])
          .addTo(map);
      } else {
        flyoverMarkerRef.current.setLngLat([sample.lon, sample.lat]);
      }

      const nextBearing = snap
        ? sample.bearing
        : lerpAngleDeg(flyoverBearingRef.current, sample.bearing, 0.08);
      flyoverBearingRef.current = nextBearing;
      flyoverMarkerRef.current?.setRotation(sample.bearing);

      map.jumpTo({
        center: [sample.lon, sample.lat],
        zoom: Math.max(15.6, Math.min(16.8, map.getZoom())),
        pitch: 62,
        bearing: nextBearing,
      });
    },
    [computedRoute, activeRouteDistTable, accentHex]
  );

  useEffect(() => {
    if (!flyoverActive || !computedRoute || computedRoute.geometry.length < 2) {
      if (flyoverRafRef.current) {
        cancelAnimationFrame(flyoverRafRef.current);
        flyoverRafRef.current = null;
      }
      flyoverMarkerRef.current?.remove();
      flyoverMarkerRef.current = null;
      return;
    }

    updateFlyoverCameraAndMarker(flyoverProgressRef.current, true);
    if (!flyoverPlaying) return;

    let lastTs = performance.now();
    // Base duration ~18s..42s scaled by route length and speed multiplier
    const baseSeconds = Math.max(14, Math.min(44, activeRouteDistTable.totalMeters / 450));

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const next = Math.min(1, flyoverProgressRef.current + (dt * flyoverSpeed) / baseSeconds);
      flyoverProgressRef.current = next;
      setFlyoverProgress(next);
      updateFlyoverCameraAndMarker(next, false);

      if (next >= 1) {
        setFlyoverPlaying(false);
        return;
      }
      flyoverRafRef.current = requestAnimationFrame(tick);
    };

    flyoverRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (flyoverRafRef.current) {
        cancelAnimationFrame(flyoverRafRef.current);
        flyoverRafRef.current = null;
      }
    };
  }, [
    flyoverActive,
    flyoverPlaying,
    flyoverSpeed,
    computedRoute,
    activeRouteDistTable.totalMeters,
    updateFlyoverCameraAndMarker,
  ]);

  const activeFlyoverInstruction = useMemo(() => {
    if (!flyoverActive || !computedRoute || computedRoute.steps.length === 0) return null;
    const sample = sampleAlongPath(computedRoute.geometry, activeRouteDistTable, flyoverProgress);
    let bestStep = computedRoute.steps[0];
    let bestDist = Infinity;
    for (const s of computedRoute.steps) {
      const d = haversineMeters([sample.lat, sample.lon], s.location);
      if (d < bestDist) {
        bestDist = d;
        bestStep = s;
      }
    }
    return bestStep;
  }, [flyoverActive, computedRoute, activeRouteDistTable, flyoverProgress]);

  const startRouteFlyover = useCallback(() => {
    if (!computedRoute || computedRoute.geometry.length < 2) return;
    flyoverProgressRef.current = 0;
    setFlyoverProgress(0);
    setFlyoverActive(true);
    setFlyoverPlaying(true);
  }, [computedRoute]);

  const stopRouteFlyover = useCallback(() => {
    setFlyoverActive(false);
    setFlyoverPlaying(false);
    if (computedRoute && computedRoute.geometry.length >= 2) {
      fitBoundsCoords(computedRoute.geometry, 15.5);
    }
  }, [computedRoute, fitBoundsCoords]);

  // Search places via Photon/Nominatim
  const handlePlaceSearch = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      const q = searchQuery.trim();
      if (!q) return;
      setAutocompleteOpen(false);
      setSearchLoading(true);
      setStatusMessage(null);
      try {
        const resp = await fetch(
          `/api/maps/search?q=${encodeURIComponent(q)}&limit=7&lat=${mapCenter.lat.toFixed(4)}&lon=${mapCenter.lon.toFixed(4)}`
        );
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          showTransientError(data.error || 'Place search failed.');
          setSearchResults([]);
          return;
        }
        const results = (data.results || []) as MapPlace[];
        setSearchResults(results);
        if (results.length > 0) {
          const top = results[0];
          setSelectedPlace(top);
          flyToPlace(top.lat, top.lon, 15, { pitch: 52 });
        } else {
          showTransientError(`No map matches found for "${q}".`);
        }
      } catch {
        showTransientError('Network error reaching place search.');
      } finally {
        setSearchLoading(false);
      }
    },
    [searchQuery, mapCenter.lat, mapCenter.lon, flyToPlace, showTransientError]
  );

  // Nearby POI search via Overpass proxy
  const handleNearbyCategory = useCallback(
    async (cat: NearbyCategory) => {
      if (activeCategory === cat) {
        setActiveCategory(null);
        setNearbyPlaces([]);
        return;
      }
      setActiveCategory(cat);
      setNearbyLoading(true);
      setStatusMessage(null);
      try {
        const resp = await fetch(
          `/api/maps/nearby?lat=${mapCenter.lat.toFixed(5)}&lon=${mapCenter.lon.toFixed(5)}&category=${cat}&radius=2800`
        );
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          showTransientError(data.error || 'Nearby places lookup failed.');
          setNearbyPlaces([]);
          return;
        }
        const places = (data.places || []) as MapPlace[];
        setNearbyPlaces(places);
        if (places.length === 0) {
          showTransientError('No matching places found within 2.8 km of current map view.');
        } else {
          fitBoundsCoords(
            places.map((p) => [p.lat, p.lon]),
            15.5
          );
        }
      } catch {
        showTransientError('Could not reach nearby places search.');
      } finally {
        setNearbyLoading(false);
      }
    },
    [activeCategory, mapCenter.lat, mapCenter.lon, fitBoundsCoords, showTransientError]
  );

  // Locate user via browser Geolocation
  const handleLocateMe = useCallback(
    (assignToOrigin = false) => {
      if (!navigator.geolocation) {
        showTransientError('Geolocation is not supported in this browser.');
        return;
      }
      setLocating(true);
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const lat = pos.coords.latitude;
          const lon = pos.coords.longitude;
          setUserLocation({ lat, lon });
          flyToPlace(lat, lon, 15.4, { pitch: 48 });
          setLocating(false);
          if (assignToOrigin) {
            const place = await reverseGeocodePoint(lat, lon);
            setWaypoints((prev) =>
              prev.map((wp, idx) =>
                idx === 0
                  ? { ...wp, query: place.name, label: `My Location (${place.name})`, lat, lon }
                  : wp
              )
            );
          }
        },
        (err) => {
          setLocating(false);
          showTransientError(err.message || 'Location access denied.');
        },
        { enableHighAccuracy: true, timeout: 10000 }
      );
    },
    [flyToPlace, reverseGeocodePoint, showTransientError]
  );

  // Saved pins toggle
  const isPlaceSaved = useCallback(
    (place: MapPlace | null) => {
      if (!place) return false;
      return savedPins.some(
        (p) => Math.abs(p.lat - place.lat) < 0.0002 && Math.abs(p.lon - place.lon) < 0.0002
      );
    },
    [savedPins]
  );

  const toggleSavePin = useCallback((place: MapPlace) => {
    setSavedPins((prev) => {
      const exists = prev.some(
        (p) => Math.abs(p.lat - place.lat) < 0.0002 && Math.abs(p.lon - place.lon) < 0.0002
      );
      if (exists) {
        return prev.filter(
          (p) => !(Math.abs(p.lat - place.lat) < 0.0002 && Math.abs(p.lon - place.lon) < 0.0002)
        );
      }
      return [{ ...place, id: `saved_${Date.now()}` }, ...prev].slice(0, 30);
    });
  }, []);

  // Route waypoint actions
  const assignPlaceToRoute = useCallback((place: MapPlace, role: 'start' | 'stop') => {
    setWaypoints((prev) => {
      const next = [...prev];
      if (role === 'start') {
        next[0] = {
          ...next[0],
          query: place.name,
          label: place.name,
          lat: place.lat,
          lon: place.lon,
        };
        return next;
      }
      const emptyIdx = next.findIndex((w, i) => i > 0 && (w.lat === null || w.lon === null));
      if (emptyIdx !== -1) {
        next[emptyIdx] = {
          ...next[emptyIdx],
          query: place.name,
          label: place.name,
          lat: place.lat,
          lon: place.lon,
        };
        return next;
      }
      if (next.length < 8) {
        next.push({
          id: makeWaypointId(),
          query: place.name,
          label: place.name,
          lat: place.lat,
          lon: place.lon,
        });
        return next;
      }
      next[next.length - 1] = {
        ...next[next.length - 1],
        query: place.name,
        label: place.name,
        lat: place.lat,
        lon: place.lon,
      };
      return next;
    });
    setDockOpen(true);
    setDockTab('route');
  }, []);

  const searchWaypointSuggestions = useCallback(
    async (wpId: string, q: string) => {
      const trimmed = q.trim();
      if (trimmed.length < 2) {
        setWaypointSuggestions([]);
        return;
      }
      setActiveWaypointSearchId(wpId);
      setWaypointSearching(true);
      try {
        const resp = await fetch(
          `/api/maps/autocomplete?q=${encodeURIComponent(trimmed)}&limit=5&lat=${mapCenter.lat.toFixed(3)}&lon=${mapCenter.lon.toFixed(3)}`
        );
        const data = await resp.json();
        if (resp.ok && data.ok && Array.isArray(data.results)) {
          setWaypointSuggestions(data.results as MapPlace[]);
        } else {
          setWaypointSuggestions([]);
        }
      } catch {
        setWaypointSuggestions([]);
      } finally {
        setWaypointSearching(false);
      }
    },
    [mapCenter.lat, mapCenter.lon]
  );

  // Debounced live autocomplete for active waypoint typing
  const waypointDebounceRef = useRef<number | null>(null);
  const handleWaypointQueryChange = useCallback(
    (wpId: string, val: string) => {
      setWaypoints((prev) =>
        prev.map((item) =>
          item.id === wpId ? { ...item, query: val, lat: null, lon: null, label: '' } : item
        )
      );
      if (waypointDebounceRef.current) window.clearTimeout(waypointDebounceRef.current);
      if (val.trim().length < 2) {
        setWaypointSuggestions([]);
        return;
      }
      waypointDebounceRef.current = window.setTimeout(() => {
        void searchWaypointSuggestions(wpId, val);
      }, 260);
    },
    [searchWaypointSuggestions]
  );

  const selectWaypointSuggestion = useCallback(
    (wpId: string, place: MapPlace) => {
      setWaypoints((prev) =>
        prev.map((wp) =>
          wp.id === wpId
            ? { ...wp, query: place.name, label: place.name, lat: place.lat, lon: place.lon }
            : wp
        )
      );
      setActiveWaypointSearchId(null);
      setWaypointSuggestions([]);
      flyToPlace(place.lat, place.lon, 14.5);
    },
    [flyToPlace]
  );

  const resolvedWaypoints = useMemo(
    () => waypoints.filter((w) => w.lat !== null && w.lon !== null),
    [waypoints]
  );

  const computeRoute = useCallback(
    async (pts: RouteWaypoint[], mode: TravelProfile) => {
      const valid = pts.filter((w) => w.lat !== null && w.lon !== null);
      if (valid.length < 2) {
        setRouteAlternatives([]);
        setSelectedRouteIndex(0);
        setActiveStepIndex(null);
        return;
      }
      setFlyoverActive(false);
      setFlyoverPlaying(false);
      setRouteLoading(true);
      setStatusMessage(null);
      try {
        const resp = await fetch('/api/maps/route', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            profile: mode,
            waypoints: valid.map((w) => ({ lat: w.lat, lon: w.lon, label: w.label || w.query })),
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          showTransientError(data.error || 'Could not compute route between these stops.');
          setRouteAlternatives([]);
          return;
        }
        const alts: ComputedRoute[] =
          Array.isArray(data.alternatives) && data.alternatives.length > 0
            ? data.alternatives
            : [
                {
                  profile: data.profile,
                  summary: data.summary,
                  distanceMeters: data.distanceMeters,
                  durationSeconds: data.durationSeconds,
                  geometry: data.geometry,
                  legs: data.legs || [],
                  steps: data.steps || [],
                },
              ];
        setRouteAlternatives(alts);
        setSelectedRouteIndex(0);
        setActiveStepIndex(null);
        if (alts[0]?.geometry?.length >= 2) {
          fitBoundsCoords(alts[0].geometry, 15.8);
        }
      } catch {
        showTransientError('Network error contacting routing engine.');
      } finally {
        setRouteLoading(false);
      }
    },
    [fitBoundsCoords, showTransientError]
  );

  const resolvedKey = useMemo(
    () => resolvedWaypoints.map((w) => `${w.lat?.toFixed(5)},${w.lon?.toFixed(5)}`).join('|'),
    [resolvedWaypoints]
  );

  useEffect(() => {
    if (resolvedWaypoints.length >= 2) {
      void computeRoute(resolvedWaypoints, profile);
    } else {
      setRouteAlternatives([]);
      setSelectedRouteIndex(0);
      setActiveStepIndex(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedKey, profile]);

  const handleSaveTripToVault = useCallback(async () => {
    if (!computedRoute || resolvedWaypoints.length < 2) return;
    const origin = resolvedWaypoints[0].label || resolvedWaypoints[0].query || 'Origin';
    const dest =
      resolvedWaypoints[resolvedWaypoints.length - 1].label ||
      resolvedWaypoints[resolvedWaypoints.length - 1].query ||
      'Destination';
    const modeLabel =
      computedRoute.profile === 'cycling'
        ? 'Cycling'
        : computedRoute.profile === 'walking'
        ? 'Walking'
        : 'Driving';

    const title = `Route: ${origin} to ${dest}`;
    const stopsMd = resolvedWaypoints
      .map(
        (w, i) =>
          `- **Stop ${STOP_LETTERS[i] ?? i + 1}**: ${w.label || w.query} (\`${w.lat?.toFixed(5)}, ${w.lon?.toFixed(5)}\`)`
      )
      .join('\n');

    const stepsMd = computedRoute.steps
      .map(
        (s, i) =>
          `${i + 1}. ${s.instruction} — *${formatShortDistance(s.distanceMeters)}* (${formatDuration(s.durationSeconds)})`
      )
      .join('\n');

    const elevLine = routeElevation
      ? `- **Elevation Gain / Loss**: +${routeElevation.gainMeters} m / -${routeElevation.lossMeters} m (Peak ${routeElevation.maxMeters} m)`
      : null;

    const content = [
      `# ${title}`,
      '',
      `- **Mode**: ${modeLabel}`,
      `- **Total Distance**: ${formatDistance(computedRoute.distanceMeters)}`,
      `- **Estimated Time**: ${formatDuration(computedRoute.durationSeconds)}`,
      ...(elevLine ? [elevLine] : []),
      `- **Planned**: ${new Date().toLocaleString()}`,
      '',
      '## Stops',
      stopsMd,
      '',
      '## Turn-by-Turn Directions',
      stepsMd || 'No step instructions returned.',
      '',
    ].join('\n');

    await onSaveTripToVault({
      title,
      content,
      summary: `${modeLabel} route · ${formatDistance(computedRoute.distanceMeters)} · ${formatDuration(computedRoute.durationSeconds)}`,
      tags: ['maps', 'route', computedRoute.profile],
    });
    setTripSavedFlash(true);
    window.setTimeout(() => setTripSavedFlash(false), 2600);
  }, [computedRoute, resolvedWaypoints, routeElevation, onSaveTripToVault]);

  const handleClearRoute = () => {
    setFlyoverActive(false);
    setFlyoverPlaying(false);
    setWaypoints([
      { id: makeWaypointId(), query: '', label: '', lat: null, lon: null },
      { id: makeWaypointId(), query: '', label: '', lat: null, lon: null },
    ]);
    setRouteAlternatives([]);
    setSelectedRouteIndex(0);
    setActiveStepIndex(null);
    setPickingWaypointId(null);
    setActiveWaypointSearchId(null);
    setWaypointSuggestions([]);
  };

  // Zoom, Pitch, Bearing & Globe Controls
  const maxZoomForLayer = LAYER_META[tileLayer].maxZoom;
  const canZoomIn = mapCenter.zoom < maxZoomForLayer;
  const canZoomOut = mapCenter.zoom > 1.8;

  const handleZoomIn = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    map.zoomIn({ duration: 280 });
  }, []);

  const handleZoomOut = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    map.zoomOut({ duration: 280 });
  }, []);

  const handleToggleTilt3D = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const isTilted = map.getPitch() > 20;
    map.easeTo({
      pitch: isTilted ? 0 : 58,
      duration: 500,
    });
  }, []);

  const handleResetNorth = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    map.easeTo({ bearing: 0, duration: 480 });
  }, []);

  const handleToggleGlobe = useCallback(() => {
    setGlobeMode((prev) => {
      const next = !prev;
      const map = mapRef.current;
      if (map && next && map.getZoom() > 4.2) {
        map.flyTo({ zoom: 2.3, pitch: 0, bearing: 0, duration: 1100 });
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        handleZoomIn();
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        handleZoomOut();
      } else if (e.key === 'Escape' && flyoverActiveRef.current) {
        stopRouteFlyover();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleZoomIn, handleZoomOut, stopRouteFlyover]);

  const moveWaypoint = (index: number, delta: -1 | 1) => {
    setWaypoints((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item);
      return next;
    });
  };

  const swapEndpoints = () => {
    setWaypoints((prev) => [...prev].reverse());
  };

  // Sync live map state snapshot so active assistant always knows what's on the map
  useEffect(() => {
    updateMapsStateSnapshot({
      center: { lat: mapCenter.lat, lon: mapCenter.lon, zoom: mapCenter.zoom },
      tileLayer,
      selectedPlace,
      routeSummary: computedRoute
        ? {
            profile: computedRoute.profile,
            stops: resolvedWaypoints.map((w) => w.label || w.query),
            distanceMeters: computedRoute.distanceMeters,
            durationSeconds: computedRoute.durationSeconds,
          }
        : null,
      trackedPoints,
      trackedTotalMeters: trackedMetrics.totalMeters,
    });
  }, [
    mapCenter.lat,
    mapCenter.lon,
    mapCenter.zoom,
    tileLayer,
    selectedPlace,
    computedRoute,
    resolvedWaypoints,
    trackedPoints,
    trackedMetrics.totalMeters,
  ]);

  // Subscribe to assistant live Maps commands
  useEffect(() => {
    if (!mapReady) return;
    return subscribeMapsCommands((cmd) => {
      if (cmd.type === 'show_place') {
        setSelectedPlace(cmd.place);
        if (cmd.results) setSearchResults(cmd.results);
        if (cmd.query !== undefined) setSearchQuery(cmd.query);
        setDockOpen(true);
        setDockTab('explore');
        flyToPlace(cmd.place.lat, cmd.place.lon, cmd.zoom ?? 15, { pitch: 54 });
      } else if (cmd.type === 'show_route') {
        setProfile(cmd.profile);
        setWaypoints(
          cmd.waypoints.map((w) => ({
            id: makeWaypointId(),
            query: w.label,
            label: w.label,
            lat: w.lat,
            lon: w.lon,
          }))
        );
        if (cmd.route) {
          setRouteAlternatives([cmd.route]);
          setSelectedRouteIndex(0);
          setActiveStepIndex(null);
          if (cmd.route.geometry.length >= 2) {
            fitBoundsCoords(cmd.route.geometry, 15.8);
          }
        }
        setDockOpen(true);
        setDockTab('route');
      } else if (cmd.type === 'show_nearby') {
        setActiveCategory(cmd.category);
        setNearbyPlaces(cmd.places);
        setDockOpen(true);
        setDockTab('explore');
        if (cmd.places.length > 0) {
          fitBoundsCoords(
            cmd.places.map((p) => [p.lat, p.lon]),
            15.5
          );
        } else if (cmd.center) {
          flyToPlace(cmd.center.lat, cmd.center.lon, 14.5);
        }
      } else if (cmd.type === 'track_points') {
        setDockOpen(true);
        setDockTab('track');
        setIsTrackingActive(true);
        if (cmd.clear) {
          setTrackedPoints([]);
          return;
        }
        const incoming: BridgeTrackedPoint[] = cmd.points.map((pt, i) => ({
          id: `trk_ai_${Date.now().toString(36)}_${i}`,
          label: pt.label || `${pt.lat.toFixed(4)}, ${pt.lon.toFixed(4)}`,
          lat: pt.lat,
          lon: pt.lon,
        }));
        setTrackedPoints((prev) => (cmd.append ? [...prev, ...incoming] : incoming));
        if (incoming.length >= 2) {
          fitBoundsCoords(
            incoming.map((p) => [p.lat, p.lon]),
            15.5
          );
        } else if (incoming.length === 1) {
          flyToPlace(incoming[0].lat, incoming[0].lon, 14.5);
        }
      } else if (cmd.type === 'set_layer') {
        setTileLayer(cmd.layer);
      } else if (cmd.type === 'fly_to') {
        flyToPlace(cmd.lat, cmd.lon, cmd.zoom ?? 14.5, { pitch: 52 });
      }
    });
  }, [mapReady, flyToPlace, fitBoundsCoords]);

  // Barehands Spatial Hand-Tracking navigation listener (pan, pinch-zoom, tap)
  useEffect(() => {
    if (!mapReady) return;
    const onBarehandsMap = (ev: Event) => {
      const map = mapRef.current;
      if (!map) return;
      const detail = (
        ev as CustomEvent<{
          type: 'pan' | 'zoom' | 'tap';
          dx?: number;
          dy?: number;
          delta?: number;
          clientX?: number;
          clientY?: number;
        }>
      ).detail;
      if (!detail) return;

      if (detail.type === 'pan') {
        const dx = detail.dx ?? 0;
        const dy = detail.dy ?? 0;
        if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
          map.panBy([-dx, -dy], { animate: false });
        }
      } else if (detail.type === 'zoom') {
        const delta = detail.delta ?? 0;
        if (Math.abs(delta) < 0.002) return;
        const maxZ = LAYER_META[tileLayer]?.maxZoom ?? 19;
        const curZ = map.getZoom();
        const nextZ = Math.max(1.8, Math.min(maxZ, curZ + delta));
        if (Math.abs(nextZ - curZ) < 0.002) return;
        const container = map.getContainer();
        const rect = container.getBoundingClientRect();
        if (typeof detail.clientX === 'number' && typeof detail.clientY === 'number') {
          const ptX = Math.max(0, Math.min(rect.width, detail.clientX - rect.left));
          const ptY = Math.max(0, Math.min(rect.height, detail.clientY - rect.top));
          const around = map.unproject([ptX, ptY]);
          map.zoomTo(nextZ, { around, duration: 0 });
          return;
        }
        map.setZoom(nextZ);
      } else if (detail.type === 'tap') {
        if (typeof detail.clientX !== 'number' || typeof detail.clientY !== 'number') return;
        const container = map.getContainer();
        const rect = container.getBoundingClientRect();
        const ptX = detail.clientX - rect.left;
        const ptY = detail.clientY - rect.top;
        if (ptX < 0 || ptX > rect.width || ptY < 0 || ptY > rect.height) return;
        const lngLat = map.unproject([ptX, ptY]);
        void reverseGeocodePoint(lngLat.lat, lngLat.lng).then((place) => {
          setSelectedPlace(place);
        });
      }
    };

    window.addEventListener('jarvis-barehands-map', onBarehandsMap);
    return () => window.removeEventListener('jarvis-barehands-map', onBarehandsMap);
  }, [mapReady, tileLayer, reverseGeocodePoint]);

  const handleSaveTrackToVault = useCallback(async () => {
    if (trackedPoints.length < 2) return;
    const title = `Tracked Path (${trackedPoints.length} points · ${formatShortDistance(trackedMetrics.totalMeters)})`;
    const pointsMd = trackedPoints
      .map((pt, idx) => {
        const seg = idx > 0 ? trackedMetrics.segmentMeters[idx - 1] ?? 0 : 0;
        const segText = idx === 0 ? 'Start' : `+${formatDistance(seg)}`;
        return `${idx + 1}. **${pt.label}** (\`${pt.lat.toFixed(5)}, ${pt.lon.toFixed(5)}\`) — *${segText}*`;
      })
      .join('\n');

    const content = [
      `# ${title}`,
      '',
      `- **Total Distance**: ${formatDistance(trackedMetrics.totalMeters)}`,
      ...(trackedAreaSqMeters > 0 ? [`- **Enclosed Area**: ${formatArea(trackedAreaSqMeters)}`] : []),
      ...(trackElevation
        ? [`- **Elevation Gain / Peak**: +${trackElevation.gainMeters} m / ${trackElevation.maxMeters} m`]
        : []),
      `- **Markers**: ${trackedPoints.length}`,
      `- **Recorded**: ${new Date().toLocaleString()}`,
      '',
      '## Tracked Markers',
      pointsMd,
      '',
    ].join('\n');

    await onSaveTripToVault({
      title,
      content,
      summary: `Tracked path · ${trackedPoints.length} points · ${formatDistance(trackedMetrics.totalMeters)}`,
      tags: ['maps', 'track', 'polyline'],
    });
    setTrackSavedFlash(true);
    window.setTimeout(() => setTrackSavedFlash(false), 2400);
  }, [trackedPoints, trackedMetrics, trackedAreaSqMeters, trackElevation, onSaveTripToVault]);

  const handleConvertTrackToRoadRoute = useCallback(() => {
    if (trackedPoints.length < 2) return;
    const sliced = trackedPoints.slice(0, 8);
    setWaypoints(
      sliced.map((pt) => ({
        id: makeWaypointId(),
        query: pt.label,
        label: pt.label,
        lat: pt.lat,
        lon: pt.lon,
      }))
    );
    setDockTab('route');
  }, [trackedPoints]);

  const handleCopyCoordinates = useCallback((lat: number, lon: number) => {
    const text = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
    void navigator.clipboard?.writeText(text);
    setCopiedCoords(true);
    window.setTimeout(() => setCopiedCoords(false), 1800);
  }, []);

  const weatherMeta = useMemo(
    () => (liveIntel ? describeWeatherCode(liveIntel.weatherCode, liveIntel.isDay) : null),
    [liveIntel]
  );
  const aqiMeta = useMemo(() => describeUsAqi(liveIntel?.usAqi ?? null), [liveIntel?.usAqi]);
  const displayTemp = useMemo(() => {
    if (!liveIntel || !Number.isFinite(liveIntel.tempC)) return null;
    if (useFahrenheit) return `${Math.round((liveIntel.tempC * 9) / 5 + 32)}°F`;
    return `${Math.round(liveIntel.tempC)}°C`;
  }, [liveIntel, useFahrenheit]);

  // Sync map camera with the General Location configured in Settings (on open & live updates)
  const syncToSettingsLocation = useCallback(
    async (flyOnResolve = true) => {
      const savedCoords = dailyBriefingEngine.getCoords();
      const savedLabel = dailyBriefingEngine.getLocation().trim();
      if (savedCoords) {
        setSettingsHome(savedCoords);
        if (flyOnResolve && mapRef.current) {
          flyToPlace(savedCoords.lat, savedCoords.lon, 13.4, { pitch: 50, duration: 1100 });
        }
        return;
      }
      if (!savedLabel || savedLabel.toLowerCase() === 'unset') {
        setSettingsHome(null);
        return;
      }
      // If user typed raw "lat, lon"
      const coordMatch = savedLabel.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
      if (coordMatch) {
        const lat = Number(coordMatch[1]);
        const lon = Number(coordMatch[2]);
        if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
          const home = { lat, lon, label: savedLabel };
          setSettingsHome(home);
          if (flyOnResolve && mapRef.current) {
            flyToPlace(lat, lon, 13.4, { pitch: 50, duration: 1100 });
          }
          return;
        }
      }
      try {
        const resp = await fetch(
          `/api/maps/autocomplete?q=${encodeURIComponent(savedLabel)}&limit=1`
        );
        let top: MapPlace | null = null;
        if (resp.ok) {
          const data = await resp.json();
          if (data?.ok && Array.isArray(data.results) && data.results.length > 0) {
            top = data.results[0] as MapPlace;
          }
        }
        if (!top) {
          const fallbackResp = await fetch(
            `/api/maps/search?q=${encodeURIComponent(savedLabel)}&limit=1`
          );
          if (fallbackResp.ok) {
            const fbData = await fallbackResp.json();
            if (fbData?.ok && Array.isArray(fbData.results) && fbData.results.length > 0) {
              top = fbData.results[0] as MapPlace;
            }
          }
        }
        if (top && Number.isFinite(top.lat) && Number.isFinite(top.lon)) {
          const home = { lat: top.lat, lon: top.lon, label: savedLabel };
          setSettingsHome(home);
          // Cache coordinates silently so subsequent opens are instant without re-geocoding
          dailyBriefingEngine.setCoords(top.lat, top.lon, savedLabel, true);
          if (flyOnResolve && mapRef.current) {
            flyToPlace(top.lat, top.lon, 13.4, { pitch: 50, duration: 1200 });
          }
        }
      } catch {
        // ignore geocode failure gracefully
      }
    },
    [flyToPlace]
  );

  useEffect(() => {
    if (!mapReady) return;
    // If Settings has a text city/ZIP without cached coords yet, resolve & fly there immediately
    if (!dailyBriefingEngine.getCoords() && dailyBriefingEngine.getLocation().trim()) {
      void syncToSettingsLocation(true);
    }
    const onSettingsLocationChanged = () => {
      void syncToSettingsLocation(true);
    };
    window.addEventListener('jarvis-settings-location-changed', onSettingsLocationChanged);
    return () =>
      window.removeEventListener('jarvis-settings-location-changed', onSettingsLocationChanged);
  }, [mapReady, syncToSettingsLocation]);

  const isTilted3D = mapCenter.pitch > 20;

  return (
    <div className="relative z-0 isolate h-full w-full overflow-hidden bg-[#03060c] select-none">
      {/* Full-Bleed 60fps WebGL 3D MapLibre Canvas */}
      <div
        ref={mapContainerRef}
        className={`jarvis-maplibre-container absolute inset-0 h-full w-full ${
          pickingWaypointId || (dockTab === 'track' && isTrackingActive) ? 'cursor-crosshair' : ''
        }`}
      />

      {/* Picking / Tracking Mode Helper Banner */}
      {(pickingWaypointId || (dockTab === 'track' && isTrackingActive)) && !flyoverActive && (
        <div className="pointer-events-none absolute top-4 left-1/2 z-30 -translate-x-1/2">
          <div className="jarvis-glass pointer-events-auto flex items-center gap-2.5 rounded-xl border border-[var(--hud-accent)]/40 px-3.5 py-2 text-xs text-[#EEF4FC] shadow-2xl">
            <Crosshair className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
            <span>
              {pickingWaypointId
                ? 'Click anywhere on the map to set this stop'
                : 'Click anywhere on the map to measure path & area'}
            </span>
            {pickingWaypointId && (
              <button
                type="button"
                onClick={() => setPickingWaypointId(null)}
                className="ml-1 rounded-md px-2 py-0.5 text-[11px] text-[#9CB3C9] hover:bg-white/[0.08] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        </div>
      )}

      {/* Transient Error Banner */}
      {statusMessage && (
        <div className="pointer-events-none absolute bottom-5 left-1/2 z-30 -translate-x-1/2">
          <div className="pointer-events-auto flex items-center gap-2 rounded-xl border border-amber-400/35 bg-[#120f08]/92 px-3.5 py-2 text-xs text-amber-100 backdrop-blur-xl shadow-2xl">
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="rounded p-0.5 text-amber-200/80 hover:text-white cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 3D Route Flyover Navigation Bar (Bottom-Center when active) */}
      {flyoverActive && computedRoute && (
        <div className="absolute bottom-6 left-1/2 z-30 w-[min(92vw,540px)] -translate-x-1/2">
          <div className="jarvis-glass rounded-2xl border border-[var(--hud-accent)]/45 bg-[#050b16]/94 p-3.5 shadow-[0_22px_60px_rgba(0,0,0,0.82)] space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--hud-accent)]/18 text-[var(--hud-accent)]">
                  <Navigation className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-white">
                    {activeFlyoverInstruction?.instruction || 'Following route'}
                  </div>
                  <div className="font-mono text-[10.5px] tabular-nums text-[#8FA6BE]">
                    {formatShortDistance(activeRouteDistTable.totalMeters * flyoverProgress)} /{' '}
                    {formatShortDistance(activeRouteDistTable.totalMeters)} ·{' '}
                    {Math.round(flyoverProgress * 100)}%
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={stopRouteFlyover}
                className="flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.12] bg-white/[0.05] px-2.5 py-1.5 text-[11px] font-medium text-[#DCE8F5] hover:bg-white/[0.12] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
                Exit
              </button>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  if (flyoverProgressRef.current >= 0.995) {
                    flyoverProgressRef.current = 0;
                    setFlyoverProgress(0);
                  }
                  setFlyoverPlaying((p) => !p);
                }}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--hud-accent)] text-[#04070D] hover:opacity-90 cursor-pointer"
                aria-label={flyoverPlaying ? 'Pause flyover' : 'Play flyover'}
              >
                {flyoverPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>

              <input
                type="range"
                min={0}
                max={1000}
                value={Math.round(flyoverProgress * 1000)}
                onChange={(e) => {
                  const val = Number(e.target.value) / 1000;
                  flyoverProgressRef.current = val;
                  setFlyoverProgress(val);
                  updateFlyoverCameraAndMarker(val, true);
                }}
                className="h-1.5 flex-1 cursor-pointer accent-[var(--hud-accent)]"
                aria-label="Flyover progress"
              />

              <div className="flex shrink-0 items-center rounded-lg border border-white/[0.1] bg-black/40 p-0.5">
                {([1, 2, 5] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setFlyoverSpeed(spd)}
                    className={`rounded-md px-2 py-0.5 font-mono text-[10.5px] font-medium transition-colors cursor-pointer ${
                      flyoverSpeed === spd
                        ? 'bg-[var(--hud-accent)]/25 text-white'
                        : 'text-[#89A0B8] hover:text-white'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Left Floating Tactical Command Dock */}
      {dockOpen ? (
        <aside className="jarvis-glass absolute top-4 bottom-4 left-4 z-20 flex w-[368px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-white/[0.11] bg-[#050b16]/90 shadow-[0_24px_60px_rgba(0,0,0,0.75)]">
          {/* Header & Tabs */}
          <div className="shrink-0 border-b border-white/[0.07] px-4 pt-3.5 pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Compass className="h-4 w-4 shrink-0 text-[var(--hud-accent)]" />
                <h1 className="truncate font-display text-sm font-semibold tracking-tight text-[#F0F6FC]">
                  Spatial Maps
                </h1>
                <span className="text-[11px] text-[#7D94AC] whitespace-nowrap">· 3D Vector</span>
              </div>
              <button
                type="button"
                onClick={() => setDockOpen(false)}
                className="rounded-lg p-1.5 text-[#88A0B8] hover:bg-white/[0.06] hover:text-white transition-colors cursor-pointer"
                title="Collapse panel"
                aria-label="Collapse maps panel"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            </div>

            {/* Segmented Mode Tabs */}
            <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl border border-white/[0.07] bg-black/35 p-1">
              {(
                [
                  { id: 'explore', label: 'Explore', icon: Search },
                  { id: 'route', label: 'Routes', icon: Route },
                  { id: 'track', label: 'Measure', icon: Ruler },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = dockTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDockTab(tab.id)}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                      active
                        ? 'bg-[var(--hud-accent)]/20 text-white shadow-sm ring-1 ring-[var(--hud-accent)]/40'
                        : 'text-[#8EA4BC] hover:bg-white/[0.04] hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Dock Body */}
          <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5">
            {dockTab === 'explore' ? (
              <>
                {/* Instant Autocomplete Search Bar */}
                <div className="relative">
                  <form onSubmit={handlePlaceSearch} className="relative flex items-center gap-1.5">
                    <div className="relative flex-1 min-w-0">
                      <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#7B92A9]" />
                      <input
                        type="text"
                        value={searchQuery}
                        onFocus={() => setAutocompleteOpen(true)}
                        onChange={(e) => {
                          setSearchQuery(e.target.value);
                          setAutocompleteOpen(true);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setAutocompleteOpen(false);
                        }}
                        placeholder="Search any city, address, landmark…"
                        className="w-full rounded-xl border border-white/[0.11] bg-[#060d1b]/95 py-2 pr-8 pl-9 text-xs text-[#EEF4FC] placeholder:text-[#667D96] focus:border-[var(--hud-accent)]/55 focus:outline-none"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setAutocompleteResults([]);
                            setSearchResults([]);
                          }}
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-[#758CA3] hover:text-white cursor-pointer"
                          aria-label="Clear search"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <button
                      type="submit"
                      disabled={searchLoading}
                      className="flex h-9 shrink-0 items-center justify-center rounded-xl border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/18 px-3 text-xs font-medium text-white hover:bg-[var(--hud-accent)]/28 disabled:opacity-50 whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {searchLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Go'}
                    </button>
                  </form>

                  {/* Live Typeahead Suggestions Dropdown */}
                  {autocompleteOpen && autocompleteResults.length > 0 && (
                    <div className="absolute top-full right-0 left-0 z-30 mt-1.5 max-h-64 overflow-y-auto rounded-xl border border-white/[0.13] bg-[#060e1d]/98 p-1 shadow-[0_18px_45px_rgba(0,0,0,0.85)] backdrop-blur-xl">
                      {autocompleteResults.map((place) => (
                        <button
                          key={place.id}
                          type="button"
                          onClick={() => {
                            setSearchQuery(place.name);
                            setAutocompleteOpen(false);
                            setSelectedPlace(place);
                            setSearchResults([place]);
                            flyToPlace(place.lat, place.lon, 15.2, { pitch: 54 });
                          }}
                          className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-white/[0.07] transition-colors cursor-pointer"
                        >
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--hud-accent)]" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-[#EFF5FC]">
                              {place.name}
                            </div>
                            <div className="truncate text-[11px] text-[#7F96AE]">
                              {place.displayName}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Nearby Quick Category Filter Buttons */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-medium text-[#8298B0]">
                    <span>Explore Nearby</span>
                    {nearbyLoading && (
                      <Loader2 className="h-3 w-3 animate-spin text-[var(--hud-accent)]" />
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {NEARBY_CATEGORIES.map((cat) => {
                      const Icon = cat.icon;
                      const active = activeCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => void handleNearbyCategory(cat.id)}
                          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-all cursor-pointer ${
                            active
                              ? 'border-[var(--hud-accent)]/50 bg-[var(--hud-accent)]/20 text-white'
                              : 'border-white/[0.08] bg-white/[0.025] text-[#9EB4CA] hover:border-white/[0.18] hover:text-white'
                          }`}
                        >
                          <Icon className="h-3 w-3" />
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Place Rich Dossier Inspector */}
                {(selectedPlace || reverseLoading) && (
                  <div className="rounded-xl border border-[var(--hud-accent)]/35 bg-[#071121]/92 p-3 space-y-2.5">
                    {reverseLoading ? (
                      <div className="flex items-center gap-2 py-2 text-xs text-[#9BB1C8]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--hud-accent)]" />
                        Resolving location details…
                      </div>
                    ) : (
                      selectedPlace && (
                        <>
                          {/* Wikipedia Hero Photo when available */}
                          {wikiDossier?.thumbnailUrl && !wikiThumbFailed && (
                            <div className="relative h-32 w-full overflow-hidden rounded-lg border border-white/[0.08] bg-[#040914]">
                              <img
                                src={wikiDossier.thumbnailUrl}
                                alt={wikiDossier.title}
                                referrerPolicy="no-referrer"
                                onError={() => setWikiThumbFailed(true)}
                                className="h-full w-full object-cover"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-[#060d1b]/90 via-transparent to-transparent" />
                              <div className="absolute right-2 bottom-2 left-2 flex items-end justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="truncate text-xs font-semibold text-white">
                                    {wikiDossier.title}
                                  </div>
                                  {wikiDossier.description && (
                                    <div className="truncate text-[10.5px] text-[#B9CCE0]">
                                      {wikiDossier.description}
                                    </div>
                                  )}
                                </div>
                                {wikiDossier.articleUrl && (
                                  <a
                                    href={wikiDossier.articleUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="shrink-0 rounded-md bg-black/60 p-1.5 text-white/90 hover:bg-black/85"
                                    title="Read full Wikipedia entry"
                                  >
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            </div>
                          )}

                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--hud-accent)]" />
                                <h2 className="truncate text-xs font-semibold text-[#F1F6FC]">
                                  {selectedPlace.name}
                                </h2>
                              </div>
                              <p className="mt-1 text-[11px] leading-relaxed text-[#8EA4BC] line-clamp-2">
                                {selectedPlace.displayName}
                              </p>
                              <div className="mt-1.5 flex items-center gap-2 font-mono text-[10.5px] tabular-nums text-[#728AA3]">
                                <span>
                                  {selectedPlace.lat.toFixed(5)}, {selectedPlace.lon.toFixed(5)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyCoordinates(selectedPlace.lat, selectedPlace.lon)
                                  }
                                  className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-[#9CB3C9] hover:bg-white/[0.08] hover:text-white cursor-pointer"
                                  title="Copy coordinates"
                                >
                                  {copiedCoords ? (
                                    <Check className="h-2.5 w-2.5 text-emerald-400" />
                                  ) : (
                                    <Copy className="h-2.5 w-2.5" />
                                  )}
                                  {copiedCoords ? 'Copied' : 'Copy'}
                                </button>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedPlace(null);
                                setRangeRingMeters(0);
                              }}
                              className="rounded-md p-1 text-[#7088A1] hover:bg-white/[0.06] hover:text-white cursor-pointer"
                              aria-label="Clear selected pin"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          {/* Encyclopedia Summary */}
                          {wikiLoading ? (
                            <div className="flex items-center gap-1.5 text-[11px] text-[#7D94AC]">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              Loading local landmark dossier…
                            </div>
                          ) : (
                            wikiDossier && (
                              <p className="text-[11px] leading-relaxed text-[#B2C5D9] line-clamp-3">
                                {wikiDossier.extract}
                              </p>
                            )
                          )}

                          {/* Tactical Geodesic Range Ring Selector */}
                          <div className="space-y-1.5 border-t border-white/[0.06] pt-2">
                            <div className="flex items-center justify-between text-[10.5px] text-[#8399B0]">
                              <span className="flex items-center gap-1">
                                <Radar className="h-3 w-3 text-[var(--hud-accent)]" />
                                Geodesic Range Ring
                              </span>
                              {rangeRingMeters > 0 && (
                                <span className="font-mono tabular-nums text-[var(--hud-accent)]">
                                  {formatShortDistance(rangeRingMeters)} radius
                                </span>
                              )}
                            </div>
                            <div className="grid grid-cols-5 gap-1">
                              {RANGE_RING_OPTIONS.map((opt) => {
                                const active = rangeRingMeters === opt.meters;
                                return (
                                  <button
                                    key={opt.label}
                                    type="button"
                                    onClick={() => {
                                      setRangeRingMeters(opt.meters);
                                      if (opt.meters > 0) {
                                        const zoomForRing =
                                          opt.meters <= 1000
                                            ? 14
                                            : opt.meters <= 5000
                                            ? 11.8
                                            : opt.meters <= 15000
                                            ? 10.2
                                            : 8.6;
                                        flyToPlace(
                                          selectedPlace.lat,
                                          selectedPlace.lon,
                                          zoomForRing,
                                          { pitch: 25 }
                                        );
                                      }
                                    }}
                                    className={`rounded-md border py-1 font-mono text-[10px] transition-colors cursor-pointer ${
                                      active
                                        ? 'border-[var(--hud-accent)]/50 bg-[var(--hud-accent)]/20 text-white'
                                        : 'border-white/[0.08] bg-white/[0.025] text-[#8EA4BC] hover:text-white'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Primary Actions */}
                          <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                            <button
                              type="button"
                              onClick={() => assignPlaceToRoute(selectedPlace, 'start')}
                              className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-[#DCE8F5] hover:bg-white/[0.09] whitespace-nowrap cursor-pointer"
                            >
                              <Navigation className="h-3 w-3 text-[var(--hud-accent)]" />
                              Start Here
                            </button>
                            <button
                              type="button"
                              onClick={() => assignPlaceToRoute(selectedPlace, 'stop')}
                              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/18 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[var(--hud-accent)]/28 whitespace-nowrap cursor-pointer"
                            >
                              <Plus className="h-3 w-3" />
                              Add Stop
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSavePin(selectedPlace)}
                              className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-[#DCE8F5] hover:bg-white/[0.09] whitespace-nowrap cursor-pointer"
                            >
                              {isPlaceSaved(selectedPlace) ? (
                                <>
                                  <BookmarkCheck className="h-3 w-3 text-[var(--hud-accent)]" />
                                  Saved
                                </>
                              ) : (
                                <>
                                  <Bookmark className="h-3 w-3" />
                                  Save Pin
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onAskAboutPlace(
                                  `Tell me helpful details, local tips, and points of interest around "${selectedPlace.name}" (${selectedPlace.displayName}, coordinates ${selectedPlace.lat.toFixed(5)}, ${selectedPlace.lon.toFixed(5)}).`
                                )
                              }
                              className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-[#DCE8F5] hover:bg-white/[0.09] whitespace-nowrap cursor-pointer"
                            >
                              <MessageSquare className="h-3 w-3 text-[var(--hud-accent)]" />
                              Ask {personaLabel}
                            </button>
                          </div>

                          {/* Nearby Notable Landmarks from Wikipedia Geosearch */}
                          {wikiLandmarks.length > 1 && (
                            <div className="space-y-1 border-t border-white/[0.06] pt-2">
                              <div className="text-[10.5px] font-medium text-[#7D94AC]">
                                Nearby Landmarks
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {wikiLandmarks.slice(0, 4).map((lm) => (
                                  <button
                                    key={`${lm.title}-${lm.lat}`}
                                    type="button"
                                    onClick={() => {
                                      setSelectedPlace({
                                        id: `wiki_${lm.lat}_${lm.lon}`,
                                        name: lm.title,
                                        displayName: `${lm.title} (${formatShortDistance(lm.distMeters)} away)`,
                                        lat: lm.lat,
                                        lon: lm.lon,
                                      });
                                      flyToPlace(lm.lat, lm.lon, 15.8, { pitch: 56 });
                                    }}
                                    className="max-w-full truncate rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-1 text-[10.5px] text-[#C2D5E8] hover:border-[var(--hud-accent)]/40 hover:text-white cursor-pointer"
                                  >
                                    {lm.title}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </>
                      )
                    )}
                  </div>
                )}

                {/* Search Results List */}
                {searchResults.length > 1 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-[#7D94AC]">
                      Search Results ({searchResults.length})
                    </div>
                    {searchResults.map((place) => (
                      <button
                        key={place.id}
                        type="button"
                        onClick={() => {
                          setSelectedPlace(place);
                          flyToPlace(place.lat, place.lon, 15.2, { pitch: 54 });
                        }}
                        className="flex w-full items-start gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2 text-left hover:border-[var(--hud-accent)]/35 hover:bg-white/[0.05] transition-colors cursor-pointer"
                      >
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--hud-accent)]" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-[#ECF3FB]">
                            {place.name}
                          </div>
                          <div className="truncate text-[11px] text-[#7D93AA]">
                            {place.displayName}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* Nearby Places List */}
                {nearbyPlaces.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-[#7D94AC]">
                      Nearby Results ({nearbyPlaces.length})
                    </div>
                    <div className="space-y-1">
                      {nearbyPlaces.map((poi) => (
                        <div
                          key={poi.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2 hover:border-white/[0.14] hover:bg-white/[0.045] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPlace(poi);
                              flyToPlace(poi.lat, poi.lon, 16, { pitch: 56 });
                            }}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="truncate text-xs font-medium text-[#ECF3FB]">
                              {poi.name}
                            </div>
                            <div className="truncate text-[11px] text-[#7D93AA]">
                              {poi.displayName}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => assignPlaceToRoute(poi, 'stop')}
                            className="shrink-0 rounded-lg border border-white/[0.08] bg-white/[0.04] px-2 py-1 text-[10.5px] font-medium text-[#C8D8E8] hover:border-[var(--hud-accent)]/40 hover:text-white cursor-pointer"
                            title="Add to route"
                          >
                            + Route
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 3D Skyline Quick Teleports */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[#7D94AC]">3D Skyline Jump</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {WORLD_TELEPORT_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleTeleport(preset)}
                        className="flex flex-col items-start rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-left hover:border-[var(--hud-accent)]/40 hover:bg-white/[0.05] transition-all cursor-pointer"
                      >
                        <span className="truncate text-xs font-medium text-[#ECF3FB]">
                          {preset.name}
                        </span>
                        <span className="truncate text-[10.5px] text-[#7890A8]">
                          {preset.region}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Saved Pins */}
                {savedPins.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-[#7D94AC]">
                      Saved Pins ({savedPins.length})
                    </div>
                    <div className="space-y-1">
                      {savedPins.map((pin) => (
                        <div
                          key={pin.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-3 py-2"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedPlace(pin);
                              flyToPlace(pin.lat, pin.lon, 15.2, { pitch: 52 });
                            }}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="truncate text-xs font-medium text-[#ECF3FB]">
                              {pin.name}
                            </div>
                            <div className="truncate font-mono text-[10.5px] tabular-nums text-[#7289A1]">
                              {pin.lat.toFixed(4)}, {pin.lon.toFixed(4)}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleSavePin(pin)}
                            className="rounded-md p-1 text-[#7088A1] hover:bg-white/[0.07] hover:text-rose-300 cursor-pointer"
                            aria-label={`Remove ${pin.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : dockTab === 'route' ? (
              /* Plan Route Tab */
              <>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'driving', label: 'Drive', icon: Car },
                      { id: 'cycling', label: 'Bike', icon: Bike },
                      { id: 'walking', label: 'Walk', icon: Footprints },
                    ] as const
                  ).map((mode) => {
                    const Icon = mode.icon;
                    const active = profile === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setProfile(mode.id)}
                        className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                          active
                            ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/18 text-white'
                            : 'border-white/[0.08] bg-white/[0.025] text-[#8DA3BA] hover:bg-white/[0.05] hover:text-white'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                        {mode.label}
                      </button>
                    );
                  })}
                </div>

                {/* Waypoints List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#7D94AC]">
                      Stops ({waypoints.length})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleLocateMe(true)}
                        className="rounded-md px-2 py-0.5 text-[11px] text-[var(--hud-accent)] hover:bg-white/[0.06] whitespace-nowrap cursor-pointer"
                      >
                        Use GPS
                      </button>
                      <button
                        type="button"
                        onClick={swapEndpoints}
                        className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-[#9BB1C8] hover:bg-white/[0.06] hover:text-white whitespace-nowrap cursor-pointer"
                      >
                        <ArrowUpDown className="h-3 w-3" />
                        Reverse
                      </button>
                    </div>
                  </div>

                  {waypoints.map((wp, idx) => {
                    const letter = STOP_LETTERS[idx] ?? String(idx + 1);
                    const isPickingThis = pickingWaypointId === wp.id;
                    const isSearchingThis = activeWaypointSearchId === wp.id;
                    return (
                      <div key={wp.id} className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold ${
                              wp.lat !== null
                                ? 'bg-[var(--hud-accent)] text-[#04070D]'
                                : 'border border-white/[0.15] bg-[#070E1B] text-[#8DA3BA]'
                            }`}
                          >
                            {letter}
                          </span>
                          <div className="relative flex-1 min-w-0">
                            <input
                              type="text"
                              value={wp.query}
                              onChange={(e) => handleWaypointQueryChange(wp.id, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void searchWaypointSuggestions(wp.id, wp.query);
                                }
                              }}
                              placeholder={
                                idx === 0
                                  ? 'Origin address or landmark…'
                                  : idx === waypoints.length - 1
                                  ? 'Destination address…'
                                  : `Stop ${letter}…`
                              }
                              className="w-full rounded-lg border border-white/[0.1] bg-[#060C17]/90 py-1.5 pr-7 pl-2.5 text-xs text-[#EEF4FC] placeholder:text-[#60778F] focus:border-[var(--hud-accent)]/50 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void searchWaypointSuggestions(wp.id, wp.query)}
                              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-[#7B92A9] hover:text-[var(--hud-accent)] cursor-pointer"
                              aria-label={`Search for Stop ${letter}`}
                            >
                              {waypointSearching && isSearchingThis ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Search className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => setPickingWaypointId(isPickingThis ? null : wp.id)}
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                              isPickingThis
                                ? 'border-[var(--hud-accent)] bg-[var(--hud-accent)]/20 text-[var(--hud-accent)]'
                                : 'border-white/[0.08] bg-white/[0.03] text-[#8DA3BA] hover:text-white'
                            }`}
                            title="Pick location on map"
                            aria-label={`Pick Stop ${letter} on map`}
                          >
                            <Crosshair className="h-3.5 w-3.5" />
                          </button>

                          {waypoints.length > 2 && (
                            <div className="flex shrink-0 items-center gap-0.5">
                              {idx > 0 && (
                                <button
                                  type="button"
                                  onClick={() => moveWaypoint(idx, -1)}
                                  className="rounded p-1 text-[#7088A1] hover:bg-white/[0.06] hover:text-white cursor-pointer"
                                  aria-label="Move stop up"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                              )}
                              {idx < waypoints.length - 1 && (
                                <button
                                  type="button"
                                  onClick={() => moveWaypoint(idx, 1)}
                                  className="rounded p-1 text-[#7088A1] hover:bg-white/[0.06] hover:text-white cursor-pointer"
                                  aria-label="Move stop down"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setWaypoints((prev) => prev.filter((item) => item.id !== wp.id))
                                }
                                className="rounded p-1 text-[#7088A1] hover:bg-white/[0.06] hover:text-rose-300 cursor-pointer"
                                aria-label="Remove stop"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>

                        {isSearchingThis && waypointSuggestions.length > 0 && (
                          <div className="ml-7 rounded-xl border border-white/[0.1] bg-[#07101E] p-1 space-y-0.5 shadow-xl">
                            {waypointSuggestions.map((sug) => (
                              <button
                                key={sug.id}
                                type="button"
                                onClick={() => selectWaypointSuggestion(wp.id, sug)}
                                className="flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white/[0.07] cursor-pointer"
                              >
                                <MapPin className="mt-0.5 h-3 w-3 shrink-0 text-[var(--hud-accent)]" />
                                <div className="min-w-0">
                                  <div className="truncate text-[11.5px] font-medium text-[#EEF4FC]">
                                    {sug.name}
                                  </div>
                                  <div className="truncate text-[10.5px] text-[#7D93AA]">
                                    {sug.displayName}
                                  </div>
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <div className="flex items-center gap-2 pt-1">
                    {waypoints.length < 8 && (
                      <button
                        type="button"
                        onClick={() =>
                          setWaypoints((prev) => [
                            ...prev,
                            { id: makeWaypointId(), query: '', label: '', lat: null, lon: null },
                          ])
                        }
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/[0.14] bg-white/[0.02] py-1.5 text-xs font-medium text-[#A8BDD3] hover:border-[var(--hud-accent)]/40 hover:text-white cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add Stop
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleClearRoute}
                      className="rounded-xl border border-white/[0.08] bg-white/[0.025] px-3 py-1.5 text-xs text-[#8DA3BA] hover:bg-white/[0.06] hover:text-white cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                {routeLoading && (
                  <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-xs text-[#A9BED3]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--hud-accent)]" />
                    Computing fastest &amp; alternative routes…
                  </div>
                )}

                {/* Alternative Routes Switcher */}
                {routeAlternatives.length > 1 && !routeLoading && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-[#7D94AC]">
                      Route Options ({routeAlternatives.length})
                    </div>
                    <div className="space-y-1">
                      {routeAlternatives.map((alt, idx) => {
                        const active = idx === selectedRouteIndex;
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => {
                              setSelectedRouteIndex(idx);
                              setActiveStepIndex(null);
                              fitBoundsCoords(alt.geometry, 15.8);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                              active
                                ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/15 text-white'
                                : 'border-white/[0.07] bg-white/[0.02] text-[#A8BDD3] hover:border-white/[0.16] hover:text-white'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="truncate text-xs font-medium">
                                {idx === 0 ? 'Fastest' : `Alternative ${idx}`} ·{' '}
                                {alt.summary || 'Route'}
                              </div>
                              <div className="font-mono text-[10.5px] tabular-nums text-[#849BB3]">
                                {formatDistance(alt.distanceMeters)}
                              </div>
                            </div>
                            <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-[var(--hud-accent)]">
                              {formatDuration(alt.durationSeconds)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Computed Route Summary + 3D Flyover + Elevation Profile */}
                {computedRoute && !routeLoading && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-[var(--hud-accent)]/35 bg-[#071121]/92 p-3 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="text-[10.5px] text-[#7890A8]">Estimated Time</div>
                          <div className="mt-0.5 font-display text-base font-semibold tabular-nums text-white">
                            {formatDuration(computedRoute.durationSeconds)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10.5px] text-[#7890A8]">Distance</div>
                          <div className="mt-0.5 font-display text-sm font-semibold tabular-nums text-[var(--hud-accent)]">
                            {formatDistance(computedRoute.distanceMeters)}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 border-t border-white/[0.06] pt-2">
                        <button
                          type="button"
                          onClick={flyoverActive ? stopRouteFlyover : startRouteFlyover}
                          className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/20 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[var(--hud-accent)]/30 whitespace-nowrap cursor-pointer"
                        >
                          {flyoverActive ? (
                            <>
                              <Pause className="h-3.5 w-3.5" />
                              Stop Flyover
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" />
                              3D Flyover
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveTripToVault()}
                          className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-[#DCE8F5] hover:bg-white/[0.1] whitespace-nowrap cursor-pointer"
                        >
                          {tripSavedFlash ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-300" />
                              Saved
                            </>
                          ) : (
                            <>
                              <Save className="h-3.5 w-3.5" />
                              Save Trip
                            </>
                          )}
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => fitBoundsCoords(computedRoute.geometry, 15.8)}
                          className="flex items-center gap-1 text-[#9CB3C9] hover:text-white cursor-pointer"
                        >
                          <Maximize2 className="h-3 w-3" />
                          Fit route
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadTextFile(
                              'route.gpx',
                              buildGpxExport(
                                computedRoute.summary || 'Planned Route',
                                computedRoute.geometry.map(([lat, lon]) => ({ lat, lon }))
                              ),
                              'application/gpx+xml'
                            )
                          }
                          className="flex items-center gap-1 text-[#9CB3C9] hover:text-white cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          Export GPX
                        </button>
                      </div>
                    </div>

                    {/* Interactive Route Elevation Chart */}
                    {routeElevation && (
                      <ElevationProfileChart
                        profile={routeElevation}
                        accentHex={accentHex}
                        onHoverPoint={setElevHoverPoint}
                      />
                    )}

                    {/* Turn-by-Turn Steps */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium text-[#7D94AC]">
                        Turn-by-Turn ({computedRoute.steps.length} steps)
                      </div>
                      <div className="space-y-1">
                        {computedRoute.steps.map((step, idx) => {
                          const isSelected = activeStepIndex === idx;
                          return (
                            <button
                              key={`${idx}-${step.location[0]}-${step.location[1]}`}
                              type="button"
                              onClick={() => {
                                setActiveStepIndex(idx);
                                flyToPlace(step.location[0], step.location[1], 16.5, {
                                  pitch: 56,
                                });
                              }}
                              className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                                isSelected
                                  ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/15 text-white'
                                  : 'border-white/[0.05] bg-white/[0.02] text-[#CFE0F0] hover:border-white/[0.12] hover:bg-white/[0.045]'
                              }`}
                            >
                              <span className="mt-0.5 w-5 shrink-0 font-mono text-[10.5px] tabular-nums text-[var(--hud-accent)]">
                                {idx + 1}.
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs leading-snug">{step.instruction}</div>
                                <div className="mt-0.5 font-mono text-[10.5px] tabular-nums text-[#768DA5]">
                                  {formatShortDistance(step.distanceMeters)} ·{' '}
                                  {formatDuration(step.durationSeconds)}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}

                {!computedRoute && !routeLoading && (
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs leading-relaxed text-[#8399B0]">
                    Type an origin and destination for instant suggestions, or click the crosshair icon beside any stop to pick directly on the 3D map.
                  </div>
                )}
              </>
            ) : (
              /* Track & Measure Tab */
              <>
                <div className="rounded-xl border border-[var(--hud-accent)]/35 bg-[#071121]/92 p-3.5 space-y-3">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="text-[10.5px] text-[#7890A8]">Path Distance</div>
                      <div className="mt-0.5 font-display text-base font-semibold tabular-nums text-white">
                        {formatDistance(trackedMetrics.totalMeters)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10.5px] text-[#7890A8]">
                        {trackedPoints.length >= 3 ? 'Enclosed Area' : 'Points'}
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-[var(--hud-accent)]">
                        {trackedPoints.length >= 3
                          ? formatArea(trackedAreaSqMeters)
                          : trackedPoints.length}
                      </div>
                    </div>
                  </div>

                  {trackedPoints.length >= 3 && (
                    <label className="flex items-center justify-between border-t border-white/[0.06] pt-2 text-[11px] text-[#A8BDD3] cursor-pointer">
                      <span>Show enclosed area overlay</span>
                      <input
                        type="checkbox"
                        checked={showAreaPolygon}
                        onChange={(e) => setShowAreaPolygon(e.target.checked)}
                        className="accent-[var(--hud-accent)] cursor-pointer"
                      />
                    </label>
                  )}

                  <div className="grid grid-cols-3 gap-1.5 border-t border-white/[0.06] pt-2">
                    <button
                      type="button"
                      onClick={() => setIsTrackingActive((v) => !v)}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        isTrackingActive
                          ? 'border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/18 text-white'
                          : 'border-white/[0.1] bg-white/[0.04] text-[#B8CAE0] hover:bg-white/[0.08]'
                      }`}
                    >
                      {isTrackingActive ? (
                        <>
                          <Pause className="h-3 w-3" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3" />
                          Resume
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={trackedPoints.length === 0}
                      onClick={() => setTrackedPoints((prev) => prev.slice(0, -1))}
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1.5 text-[11px] font-medium text-[#DCE8F5] hover:bg-white/[0.08] disabled:opacity-35 whitespace-nowrap cursor-pointer"
                    >
                      <Undo2 className="h-3 w-3" />
                      Undo
                    </button>
                    <button
                      type="button"
                      disabled={trackedPoints.length === 0}
                      onClick={() => setTrackedPoints([])}
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2 py-1.5 text-[11px] font-medium text-[#DCE8F5] hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-35 whitespace-nowrap cursor-pointer"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear
                    </button>
                  </div>

                  {trackedPoints.length >= 2 && (
                    <div className="space-y-1.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={handleConvertTrackToRoadRoute}
                          className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-2.5 py-1.5 text-[11px] font-medium text-[#DCE8F5] hover:border-[var(--hud-accent)]/40 hover:text-white whitespace-nowrap cursor-pointer"
                        >
                          <Route className="h-3 w-3 text-[var(--hud-accent)]" />
                          Snap to Roads
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveTrackToVault()}
                          className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/15 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[var(--hud-accent)]/25 whitespace-nowrap cursor-pointer"
                        >
                          {trackSavedFlash ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-300" />
                              Saved
                            </>
                          ) : (
                            <>
                              <Save className="h-3 w-3" />
                              Save Vault
                            </>
                          )}
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            downloadTextFile(
                              'tracked-path.gpx',
                              buildGpxExport('Tracked Path', trackedPoints),
                              'application/gpx+xml'
                            )
                          }
                          className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.025] px-2 py-1 text-[10.5px] text-[#A8BDD3] hover:text-white cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          Export GPX
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadTextFile(
                              'tracked-path.geojson',
                              buildGeoJsonExport('Tracked Path', trackedPoints),
                              'application/geo+json'
                            )
                          }
                          className="flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.025] px-2 py-1 text-[10.5px] text-[#A8BDD3] hover:text-white cursor-pointer"
                        >
                          <Download className="h-3 w-3" />
                          Export GeoJSON
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {trackElevation && (
                  <ElevationProfileChart
                    profile={trackElevation}
                    accentHex={accentHex}
                    onHoverPoint={setElevHoverPoint}
                  />
                )}

                {trackedPoints.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-[#7D94AC]">
                        Tracked Markers ({trackedPoints.length})
                      </span>
                      {trackedPoints.length >= 2 && (
                        <button
                          type="button"
                          onClick={() =>
                            fitBoundsCoords(
                              trackedPoints.map((p) => [p.lat, p.lon]),
                              16
                            )
                          }
                          className="text-[11px] text-[var(--hud-accent)] hover:underline cursor-pointer"
                        >
                          Fit Path
                        </button>
                      )}
                    </div>

                    <div className="space-y-1">
                      {trackedPoints.map((pt, idx) => {
                        const segMeters = idx > 0 ? trackedMetrics.segmentMeters[idx - 1] ?? 0 : 0;
                        return (
                          <div
                            key={pt.id}
                            className="flex items-center gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 hover:border-white/[0.14] transition-colors"
                          >
                            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--hud-accent)]/20 font-mono text-[10.5px] font-semibold text-[var(--hud-accent)]">
                              {idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => flyToPlace(pt.lat, pt.lon, 15.6)}
                              className="min-w-0 flex-1 text-left cursor-pointer"
                            >
                              <div className="truncate text-xs font-medium text-[#ECF3FB]">
                                {pt.label}
                              </div>
                              <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] tabular-nums text-[#748BA3]">
                                <span>
                                  {pt.lat.toFixed(4)}, {pt.lon.toFixed(4)}
                                </span>
                                {idx > 0 && (
                                  <span className="text-[var(--hud-accent)]">
                                    +{formatShortDistance(segMeters)}
                                  </span>
                                )}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setTrackedPoints((prev) => prev.filter((item) => item.id !== pt.id))
                              }
                              className="rounded-md p-1 text-[#7088A1] hover:bg-white/[0.07] hover:text-rose-300 cursor-pointer"
                              aria-label={`Remove tracked marker ${idx + 1}`}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs leading-relaxed text-[#8399B0]">
                    Click anywhere on the map to plot sequential points. Distance, elevation profile, and enclosed area update dynamically as you draw.
                  </div>
                )}
              </>
            )}
          </div>
        </aside>
      ) : (
        <button
          type="button"
          onClick={() => setDockOpen(true)}
          className="jarvis-glass absolute top-4 left-4 z-20 flex items-center gap-2 rounded-xl border border-white/[0.12] px-3.5 py-2.5 text-xs font-medium text-[#EEF4FC] hover:border-[var(--hud-accent)]/45 transition-all shadow-xl cursor-pointer"
        >
          <Compass className="h-4 w-4 text-[var(--hud-accent)]" />
          <span>Spatial Maps</span>
          <ChevronRight className="h-3.5 w-3.5 text-[#8AA0B8]" />
        </button>
      )}

      {/* Top-Right Floating Live Weather HUD & Style/3D Controls */}
      <div className="absolute top-4 right-4 z-20 flex flex-col items-end gap-2">
        <div className="flex flex-wrap items-center justify-end gap-2">
          {/* Real-Time Local Weather, Wind, Elevation & AQI Bar */}
          {liveIntel && weatherMeta && displayTemp && (
            <button
              type="button"
              onClick={() => setUseFahrenheit((v) => !v)}
              title="Live atmospheric conditions at map focus — click to switch °F / °C"
              className="jarvis-glass hidden sm:flex items-center gap-2.5 rounded-xl border border-white/[0.12] bg-[#050b16]/88 px-3 py-2 text-[11px] text-[#E5EFFA] shadow-xl hover:border-[var(--hud-accent)]/40 transition-colors cursor-pointer"
            >
              <WeatherIcon
                category={weatherMeta.category}
                className="h-3.5 w-3.5 shrink-0 text-[var(--hud-accent)]"
              />
              <span className="font-mono font-semibold tabular-nums text-white">{displayTemp}</span>
              <span className="text-[#9AB1C8]">{weatherMeta.label}</span>
              <span aria-hidden="true" className="text-white/20">
                ·
              </span>
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#9AB1C8]">
                <Wind className="h-3 w-3 text-[#7B93AC]" />
                {Math.round(liveIntel.windKmh)} km/h
              </span>
              {liveIntel.usAqi !== null && (
                <>
                  <span aria-hidden="true" className="text-white/20">
                    ·
                  </span>
                  <span className={`font-mono tabular-nums ${aqiMeta.toneClass}`}>
                    AQI {liveIntel.usAqi} {aqiMeta.label}
                  </span>
                </>
              )}
              {liveIntel.elevationMeters !== null && (
                <>
                  <span aria-hidden="true" className="text-white/20">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#9AB1C8]">
                    <Mountain className="h-3 w-3 text-[#7B93AC]" />
                    {liveIntel.elevationMeters}m
                  </span>
                </>
              )}
            </button>
          )}

          {/* 3D Orbital Globe Toggle */}
          <button
            type="button"
            onClick={handleToggleGlobe}
            title={globeMode ? 'Switch to Flat Mercator' : 'Switch to 3D Orbital Globe'}
            className={`jarvis-glass flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors shadow-xl cursor-pointer ${
              globeMode
                ? 'border-[var(--hud-accent)]/50 bg-[var(--hud-accent)]/20 text-white'
                : 'border-white/[0.12] bg-[#050b16]/88 text-[#D8E6F4] hover:border-[var(--hud-accent)]/45'
            }`}
          >
            <Globe className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
            <span>{globeMode ? 'Globe' : 'Flat'}</span>
          </button>

          {/* Map Layer & 3D Buildings Switcher */}
          <button
            type="button"
            onClick={() => setLayerMenuOpen((v) => !v)}
            className="jarvis-glass flex items-center gap-2 rounded-xl border border-white/[0.12] bg-[#050b16]/88 px-3 py-2 text-xs font-medium text-[#E5EFFA] hover:border-[var(--hud-accent)]/45 whitespace-nowrap transition-colors shadow-xl cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
            <span>{LAYER_META[tileLayer].label}</span>
          </button>
        </div>

        {layerMenuOpen && (
          <div className="jarvis-glass w-52 overflow-hidden rounded-xl border border-white/[0.13] bg-[#060d1c]/95 p-1.5 shadow-2xl space-y-1">
            {(Object.keys(LAYER_META) as TileLayerKey[]).map((key) => {
              const active = tileLayer === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setTileLayer(key);
                    setLayerMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--hud-accent)]/20 text-white'
                      : 'text-[#A6BCD2] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <div>
                    <div className="text-xs font-medium">{LAYER_META[key].label}</div>
                    <div className="text-[10px] text-[#7D94AC]">{LAYER_META[key].subtitle}</div>
                  </div>
                  {active && <Check className="h-3.5 w-3.5 text-[var(--hud-accent)]" />}
                </button>
              );
            })}

            <div className="my-1 h-px bg-white/[0.08]" />

            <button
              type="button"
              onClick={() => setBuildings3D((v) => !v)}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-[#C6D8EA] hover:bg-white/[0.06] cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
                3D Buildings
              </span>
              <span className="font-mono text-[10px] text-[var(--hud-accent)]">
                {buildings3D ? 'ON' : 'OFF'}
              </span>
            </button>

            {tileLayer === 'satellite' && (
              <button
                type="button"
                onClick={() => setSatelliteLabels((v) => !v)}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-[#C6D8EA] hover:bg-white/[0.06] cursor-pointer"
              >
                <span>Hybrid Road Labels</span>
                <span className="font-mono text-[10px] text-[var(--hud-accent)]">
                  {satelliteLabels ? 'ON' : 'OFF'}
                </span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Bottom-Right 3D Camera, Compass, Zoom & GPS Controls */}
      <div className="absolute right-4 bottom-8 z-20 flex flex-col items-end gap-2.5">
        {/* 3D Tilt & Compass Group */}
        <div className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.11] bg-[#050A13]/92 backdrop-blur-xl shadow-[0_14px_36px_rgba(0,0,0,0.75)]">
          <button
            type="button"
            onClick={handleToggleTilt3D}
            className={`flex h-10 w-10 items-center justify-center font-mono text-[11px] font-bold transition-all cursor-pointer ${
              isTilted3D
                ? 'bg-[var(--hud-accent)]/20 text-[var(--hud-accent)]'
                : 'text-[#DCE8F6] hover:bg-white/[0.06]'
            }`}
            title={isTilted3D ? 'Switch to 2D Top-Down view' : 'Tilt into 3D Perspective'}
            aria-label="Toggle 3D tilt"
          >
            {isTilted3D ? '3D' : '2D'}
          </button>

          <div className="mx-2 h-px bg-white/[0.08]" />

          <button
            type="button"
            onClick={handleResetNorth}
            className="flex h-10 w-10 items-center justify-center text-[#DCE8F6] hover:bg-[var(--hud-accent)]/15 hover:text-[var(--hud-accent)] transition-colors cursor-pointer"
            title={`Heading ${Math.round(((mapCenter.bearing % 360) + 360) % 360)}° — click to align North`}
            aria-label="Reset compass to North"
          >
            <Compass
              className="h-4 w-4 transition-transform duration-150"
              style={{ transform: `rotate(${-mapCenter.bearing}deg)` }}
            />
          </button>
        </div>

        {/* Zoom Control */}
        <div
          role="group"
          aria-label="Map zoom controls"
          className="flex flex-col overflow-hidden rounded-2xl border border-white/[0.11] bg-[#050A13]/92 backdrop-blur-xl shadow-[0_14px_36px_rgba(0,0,0,0.75)]"
        >
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={!canZoomIn}
            className="flex h-10 w-10 items-center justify-center text-[#DCE8F6] transition-all hover:bg-[var(--hud-accent)]/15 hover:text-[var(--hud-accent)] active:scale-95 disabled:opacity-30 cursor-pointer"
            title="Zoom in (+)"
            aria-label="Zoom in"
          >
            <Plus className="h-4 w-4 stroke-[2.2]" />
          </button>

          <div className="mx-2 h-px bg-white/[0.08]" />

          <div className="flex h-7 w-10 items-center justify-center bg-black/35 font-mono text-[10px] font-medium tabular-nums text-[#8EA6BF]">
            Z{Math.round(mapCenter.zoom)}
          </div>

          <div className="mx-2 h-px bg-white/[0.08]" />

          <button
            type="button"
            onClick={handleZoomOut}
            disabled={!canZoomOut}
            className="flex h-10 w-10 items-center justify-center text-[#DCE8F6] transition-all hover:bg-[var(--hud-accent)]/15 hover:text-[var(--hud-accent)] active:scale-95 disabled:opacity-30 cursor-pointer"
            title="Zoom out (-)"
            aria-label="Zoom out"
          >
            <Minus className="h-4 w-4 stroke-[2.2]" />
          </button>
        </div>

        {/* Settings General Location Home Button */}
        {settingsHome && (
          <button
            type="button"
            onClick={() =>
              flyToPlace(settingsHome.lat, settingsHome.lon, 13.4, { pitch: 50, duration: 1100 })
            }
            className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/[0.11] bg-[#050A13]/92 text-[#DCE8F6] backdrop-blur-xl shadow-[0_12px_32px_rgba(0,0,0,0.7)] transition-all hover:border-[var(--hud-accent)]/45 hover:bg-[var(--hud-accent)]/14 hover:text-[var(--hud-accent)] active:scale-95 cursor-pointer"
            title={`Jump to Settings location: ${settingsHome.label}`}
            aria-label={`Jump to Settings location ${settingsHome.label}`}
          >
            <Home className="h-4 w-4" />
          </button>
        )}

        {/* Locate Me GPS Button */}
        <button
          type="button"
          onClick={() => handleLocateMe(false)}
          disabled={locating}
          className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/[0.11] bg-[#050A13]/92 text-[var(--hud-accent)] backdrop-blur-xl shadow-[0_12px_32px_rgba(0,0,0,0.7)] transition-all hover:border-[var(--hud-accent)]/45 hover:bg-[var(--hud-accent)]/14 active:scale-95 disabled:opacity-50 cursor-pointer"
          title="Center on my GPS location"
          aria-label="Center on my GPS location"
        >
          {locating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Crosshair className="h-4 w-4" />
          )}
        </button>

        {/* Live Coordinates + Pitch Readout */}
        <div className="rounded-xl border border-white/[0.09] bg-[#050A13]/88 px-2.5 py-1 font-mono text-[10.5px] tabular-nums text-[#8EA6BF] backdrop-blur-xl shadow-lg">
          {mapCenter.lat.toFixed(4)}, {mapCenter.lon.toFixed(4)}
          {isTilted3D ? ` · ${Math.round(mapCenter.pitch)}°` : ''}
        </div>
      </div>
    </div>
  );
}
