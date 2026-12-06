import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  loadLeaflet,
  type LatLngTuple,
  type LeafletDivIcon,
  type LeafletLayerGroup,
  type LeafletMap,
  type LeafletMarker,
  type LeafletMouseEvent,
  type LeafletNamespace,
  type LeafletTileLayer,
} from '../engine/leafletLoader';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bike,
  Bookmark,
  BookmarkCheck,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Compass,
  Crosshair,
  Footprints,
  Fuel,
  HeartPulse,
  Hotel,
  Layers,
  Loader2,
  MapPin,
  Maximize2,
  MessageSquare,
  Minus,
  Navigation,
  Pause,
  Play,
  Plus,
  Route,
  Ruler,
  Save,
  Search,
  ShoppingBag,
  Trash2,
  Trees,
  Undo2,
  Utensils,
  X,
} from 'lucide-react';
import { HUD_THEMES, type HudPersona } from '../engine/hudTheme';
import {
  calculatePolylineDistanceMeters,
  subscribeMapsCommands,
  updateMapsStateSnapshot,
  type BridgeTrackedPoint,
} from '../engine/mapsBridge';

type TileLayerKey = 'dark' | 'street' | 'satellite' | 'terrain';
type TravelProfile = 'driving' | 'cycling' | 'walking';
type NearbyCategory = 'coffee' | 'food' | 'fuel' | 'park' | 'hospital' | 'hotel' | 'groceries';
type DockTab = 'explore' | 'route' | 'track';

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
  distanceMeters: number;
  durationSeconds: number;
  geometry: Array<[number, number]>;
  legs: Array<{ distanceMeters: number; durationSeconds: number; summary: string }>;
  steps: RouteStep[];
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

const TILE_LAYERS: Record<
  TileLayerKey,
  { label: string; url: string; attribution: string; maxZoom: number; subdomains?: string }
> = {
  dark: {
    label: 'Obsidian',
    url: '/api/maps/tiles/dark/{z}/{x}/{y}',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  street: {
    label: 'Street',
    url: '/api/maps/tiles/street/{z}/{x}/{y}',
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  },
  satellite: {
    label: 'Satellite',
    url: '/api/maps/tiles/satellite/{z}/{x}/{y}',
    attribution: 'Imagery &copy; Esri & OpenStreetMap contributors',
    maxZoom: 19,
  },
  terrain: {
    label: 'Terrain',
    url: '/api/maps/tiles/terrain/{z}/{x}/{y}',
    attribution: '&copy; OpenStreetMap contributors, SRTM | Style: &copy; OpenTopoMap',
    maxZoom: 17,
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

function createSafeTooltipNode(title: string, subtitle?: string): HTMLElement {
  const wrap = document.createElement('div');
  wrap.className = 'text-xs leading-snug';
  const t = document.createElement('div');
  t.className = 'font-medium text-[#EEF4FC]';
  t.textContent = title;
  wrap.appendChild(t);
  if (subtitle) {
    const sub = document.createElement('div');
    sub.className = 'text-[10.5px] text-[#8FA4BA] mt-0.5 max-w-[220px] truncate';
    sub.textContent = subtitle;
    wrap.appendChild(sub);
  }
  return wrap;
}

function createPinIcon(
  L: LeafletNamespace,
  accentHex: string,
  kind: 'selected' | 'nearby' | 'user' | 'step'
): LeafletDivIcon {
  if (kind === 'user') {
    return L.divIcon({
      className: 'jarvis-map-marker',
      iconSize: [22, 22],
      iconAnchor: [11, 11],
      html: `<div style="width:22px;height:22px;border-radius:9999px;background:${accentHex}33;border:2px solid #ffffff;display:flex;align-items:center;justify-content:center;box-shadow:0 0 14px ${accentHex};"><div style="width:9px;height:9px;border-radius:9999px;background:${accentHex};"></div></div>`,
    });
  }
  if (kind === 'nearby') {
    return L.divIcon({
      className: 'jarvis-map-marker',
      iconSize: [16, 16],
      iconAnchor: [8, 8],
      html: `<div style="width:14px;height:14px;border-radius:9999px;background:#09111E;border:2.5px solid ${accentHex};box-shadow:0 2px 10px rgba(0,0,0,0.75);"></div>`,
    });
  }
  if (kind === 'step') {
    return L.divIcon({
      className: 'jarvis-map-marker',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
      html: `<div style="width:18px;height:18px;border-radius:9999px;background:#F8FAFC;border:3px solid ${accentHex};box-shadow:0 0 16px ${accentHex};"></div>`,
    });
  }
  return L.divIcon({
    className: 'jarvis-map-marker',
    iconSize: [28, 36],
    iconAnchor: [14, 34],
    html: `<svg width="28" height="36" viewBox="0 0 28 36" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 4px 10px rgba(0,0,0,0.75));"><path d="M14 1.5C7.1 1.5 1.5 7.1 1.5 14C1.5 22.8 14 34.5 14 34.5C14 34.5 26.5 22.8 26.5 14C26.5 7.1 20.9 1.5 14 1.5Z" fill="#060D18" stroke="${accentHex}" stroke-width="2.2"/><circle cx="14" cy="14" r="5" fill="${accentHex}"/></svg>`,
  });
}

function createStopIcon(
  L: LeafletNamespace,
  letter: string,
  accentHex: string,
  isEndpoint: boolean
): LeafletDivIcon {
  const safeLetter = letter.slice(0, 1).replace(/[^A-Z0-9]/g, '') || 'A';
  const bg = isEndpoint ? accentHex : '#09111E';
  const fg = isEndpoint ? '#04070D' : '#F0F6FC';
  const border = isEndpoint ? '#04070D' : accentHex;
  return L.divIcon({
    className: 'jarvis-map-marker',
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    html: `<div style="width:28px;height:28px;border-radius:9999px;background:${bg};color:${fg};border:2px solid ${border};font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,0.8);">${safeLetter}</div>`,
  });
}

function createTrackPointIcon(
  L: LeafletNamespace,
  indexNumber: number,
  accentHex: string,
  isFirstOrLast: boolean
): LeafletDivIcon {
  const safeNum = String(Math.max(1, Math.min(999, Math.round(indexNumber))));
  const bg = isFirstOrLast ? accentHex : '#08111F';
  const fg = isFirstOrLast ? '#04070D' : '#EEF4FC';
  const border = isFirstOrLast ? '#04070D' : accentHex;
  return L.divIcon({
    className: 'jarvis-map-marker',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `<div style="width:26px;height:26px;border-radius:9999px;background:${bg};color:${fg};border:2px solid ${border};font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 0 14px ${accentHex}66,0 4px 12px rgba(0,0,0,0.85);">${safeNum}</div>`,
  });
}

export function MapsStage({ persona, onSaveTripToVault, onAskAboutPlace }: MapsStageProps) {
  const accentHex = HUD_THEMES[persona]?.accent ?? '#38BDF8';

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const leafletRef = useRef<LeafletNamespace | null>(null);
  const mapRef = useRef<LeafletMap | null>(null);
  const tileLayerRef = useRef<LeafletTileLayer | null>(null);
  const routeLayerGroupRef = useRef<LeafletLayerGroup | null>(null);
  const markersLayerGroupRef = useRef<LeafletLayerGroup | null>(null);
  const userMarkerRef = useRef<LeafletMarker | null>(null);
  const activeStepMarkerRef = useRef<LeafletMarker | null>(null);
  const [mapReady, setMapReady] = useState(false);

  const [dockOpen, setDockOpen] = useState(true);
  const [dockTab, setDockTab] = useState<DockTab>('explore');
  const [tileLayer, setTileLayer] = useState<TileLayerKey>('dark');
  const [layerMenuOpen, setLayerMenuOpen] = useState(false);

  const [mapCenter, setMapCenter] = useState<{ lat: number; lon: number; zoom: number }>({
    lat: 37.7749,
    lon: -122.4194,
    zoom: 12,
  });

  // Search & Explore state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<MapPlace[]>([]);
  const [selectedPlace, setSelectedPlace] = useState<MapPlace | null>(null);
  const [reverseLoading, setReverseLoading] = useState(false);

  // Nearby POIs state
  const [activeCategory, setActiveCategory] = useState<NearbyCategory | null>(null);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyPlaces, setNearbyPlaces] = useState<MapPlace[]>([]);

  // Saved pins
  const [savedPins, setSavedPins] = useState<MapPlace[]>(() => loadSavedPins());

  // Route planner state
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
  const [computedRoute, setComputedRoute] = useState<ComputedRoute | null>(null);
  const [activeStepIndex, setActiveStepIndex] = useState<number | null>(null);
  const [tripSavedFlash, setTripSavedFlash] = useState(false);

  // Route tracking (click-to-add markers + live polyline + dynamic distance)
  const [trackedPoints, setTrackedPoints] = useState<BridgeTrackedPoint[]>([]);
  const [isTrackingActive, setIsTrackingActive] = useState(true);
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

  const trackedMetrics = useMemo(
    () => calculatePolylineDistanceMeters(trackedPoints),
    [trackedPoints]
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

  // Initialize Leaflet map via zero-install vendored bundle
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || mapRef.current) return;

    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    let mountedMap: LeafletMap | null = null;

    void loadLeaflet()
      .then((L) => {
        if (cancelled || !mapContainerRef.current || mapRef.current) return;
        leafletRef.current = L;

        const map = L.map(mapContainerRef.current, {
          center: [37.7749, -122.4194],
          zoom: 12,
          minZoom: 2,
          zoomSnap: 0.25,
          zoomDelta: 0.5,
          zoomControl: false,
          attributionControl: true,
        });

        const initialCfg = TILE_LAYERS.dark;
        const tiles = L.tileLayer(initialCfg.url, {
          attribution: initialCfg.attribution,
          maxZoom: initialCfg.maxZoom,
          ...(initialCfg.subdomains ? { subdomains: initialCfg.subdomains } : {}),
        }).addTo(map);

        const routeGroup = L.layerGroup().addTo(map);
        const markersGroup = L.layerGroup().addTo(map);

        mountedMap = map;
        mapRef.current = map;
        tileLayerRef.current = tiles;
        routeLayerGroupRef.current = routeGroup;
        markersLayerGroupRef.current = markersGroup;

        map.on('moveend zoomend', () => {
          const c = map.getCenter();
          setMapCenter({ lat: c.lat, lon: c.lng, zoom: map.getZoom() });
        });

        map.on('click', async (e: LeafletMouseEvent) => {
          const { lat, lng: lon } = e.latlng;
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

          // Live Route Tracker mode: drop numbered point immediately, draw polyline & recalculate distance dynamically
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

        resizeObserver = new ResizeObserver(() => {
          map.invalidateSize();
        });
        resizeObserver.observe(mapContainerRef.current);
        setMapReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          showTransientError('Could not initialize OpenStreetMap Leaflet engine.');
        }
      });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      mountedMap?.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      routeLayerGroupRef.current = null;
      markersLayerGroupRef.current = null;
      userMarkerRef.current = null;
      activeStepMarkerRef.current = null;
      setMapReady(false);
    };
  }, [reverseGeocodePoint, showTransientError]);

  // Swap tile layer cleanly
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L || !mapReady) return;
    const prevLayer = tileLayerRef.current;
    const cfg = TILE_LAYERS[tileLayer];
    const nextLayer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
      ...(cfg.subdomains ? { subdomains: cfg.subdomains } : {}),
    }).addTo(map);
    tileLayerRef.current = nextLayer;
    if (prevLayer) {
      map.removeLayer(prevLayer);
    }
    map.invalidateSize();
  }, [tileLayer, mapReady]);

  // Render markers (selected place, nearby POIs, route waypoints)
  useEffect(() => {
    const group = markersLayerGroupRef.current;
    const L = leafletRef.current;
    if (!group || !L || !mapReady) return;
    group.clearLayers();

    // Nearby POI markers
    for (const poi of nearbyPlaces) {
      const marker = L.marker([poi.lat, poi.lon], {
        icon: createPinIcon(L, accentHex, 'nearby'),
      });
      marker.bindTooltip(createSafeTooltipNode(poi.name, poi.displayName), {
        direction: 'top',
        offset: [0, -8],
      });
      marker.on('click', () => {
        setSelectedPlace(poi);
        setDockOpen(true);
        setDockTab('explore');
      });
      marker.addTo(group);
    }

    // Selected place pin
    if (selectedPlace) {
      const marker = L.marker([selectedPlace.lat, selectedPlace.lon], {
        icon: createPinIcon(L, accentHex, 'selected'),
        zIndexOffset: 500,
      });
      marker.bindTooltip(createSafeTooltipNode(selectedPlace.name, selectedPlace.displayName), {
        direction: 'top',
        offset: [0, -34],
      });
      marker.addTo(group);
    }

    // Route waypoint markers
    const resolved = waypoints.filter((w) => w.lat !== null && w.lon !== null);
    waypoints.forEach((wp, idx) => {
      if (wp.lat === null || wp.lon === null) return;
      const letter = STOP_LETTERS[idx] ?? String(idx + 1);
      const isEndpoint = idx === 0 || idx === waypoints.length - 1 || resolved.length <= 2;
      const marker = L.marker([wp.lat, wp.lon], {
        icon: createStopIcon(L, letter, accentHex, isEndpoint),
        zIndexOffset: 700,
      });
      marker.bindTooltip(createSafeTooltipNode(`Stop ${letter}: ${wp.label || wp.query}`), {
        direction: 'top',
        offset: [0, -14],
      });
      marker.addTo(group);
    });

    // Live Route Tracker numbered markers
    trackedPoints.forEach((pt, idx) => {
      const isEndpoint = idx === 0 || idx === trackedPoints.length - 1;
      const segMeters = idx > 0 ? trackedMetrics.segmentMeters[idx - 1] ?? 0 : 0;
      const subtitle =
        idx === 0
          ? 'Track Start'
          : `+${formatShortDistance(segMeters)} from Point ${idx}`;
      const marker = L.marker([pt.lat, pt.lon], {
        icon: createTrackPointIcon(L, idx + 1, accentHex, isEndpoint),
        zIndexOffset: 760,
      });
      marker.bindTooltip(createSafeTooltipNode(`Point ${idx + 1}: ${pt.label}`, subtitle), {
        direction: 'top',
        offset: [0, -14],
      });
      marker.addTo(group);
    });
  }, [nearbyPlaces, selectedPlace, waypoints, trackedPoints, trackedMetrics.segmentMeters, accentHex, mapReady]);

  // Render route polyline & live tracked path polyline
  useEffect(() => {
    const group = routeLayerGroupRef.current;
    const L = leafletRef.current;
    if (!group || !L || !mapReady) return;
    group.clearLayers();

    if (computedRoute && computedRoute.geometry.length >= 2) {
      // Soft glow underlay
      L.polyline(computedRoute.geometry, {
        color: accentHex,
        weight: 10,
        opacity: 0.22,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);

      // Crisp primary route path
      L.polyline(computedRoute.geometry, {
        color: accentHex,
        weight: 4,
        opacity: 0.96,
        lineCap: 'round',
        lineJoin: 'round',
        dashArray: computedRoute.profile === 'walking' ? '6 8' : undefined,
      }).addTo(group);
    }

    if (trackedPoints.length >= 2) {
      const coords: LatLngTuple[] = trackedPoints.map((pt) => [pt.lat, pt.lon]);
      // Soft glow underlay for tracked route polyline
      L.polyline(coords, {
        color: accentHex,
        weight: 9,
        opacity: 0.2,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);

      // Crisp dashed-glow polyline connecting every tracked marker dynamically
      L.polyline(coords, {
        color: '#F8FAFC',
        weight: 3,
        opacity: 0.92,
        lineCap: 'round',
        lineJoin: 'round',
        dashArray: '8 6',
      }).addTo(group);
    }
  }, [computedRoute, trackedPoints, accentHex, mapReady]);

  // Render user GPS marker
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L || !mapReady) return;
    if (userMarkerRef.current) {
      map.removeLayer(userMarkerRef.current);
      userMarkerRef.current = null;
    }
    if (!userLocation) return;
    const marker = L.marker([userLocation.lat, userLocation.lon], {
      icon: createPinIcon(L, accentHex, 'user'),
      zIndexOffset: 800,
    });
    marker.bindTooltip(createSafeTooltipNode('Your Location'), { direction: 'top', offset: [0, -10] });
    marker.addTo(map);
    userMarkerRef.current = marker;
  }, [userLocation, accentHex, mapReady]);

  // Render highlighted step marker
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L || !mapReady) return;
    if (activeStepMarkerRef.current) {
      map.removeLayer(activeStepMarkerRef.current);
      activeStepMarkerRef.current = null;
    }
    if (activeStepIndex === null || !computedRoute) return;
    const step = computedRoute.steps[activeStepIndex];
    if (!step) return;
    const marker = L.marker(step.location, {
      icon: createPinIcon(L, accentHex, 'step'),
      zIndexOffset: 900,
    });
    marker.bindTooltip(createSafeTooltipNode(step.instruction, formatShortDistance(step.distanceMeters)), {
      direction: 'top',
      offset: [0, -10],
    });
    marker.addTo(map);
    activeStepMarkerRef.current = marker;
  }, [activeStepIndex, computedRoute, accentHex, mapReady]);

  const flyToPlace = useCallback((lat: number, lon: number, zoom = 15) => {
    mapRef.current?.flyTo([lat, lon], zoom, { duration: 0.75 });
  }, []);

  const fitRouteBounds = useCallback((geometry: Array<[number, number]>) => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L || geometry.length < 2) return;
    const bounds = L.latLngBounds(geometry.map(([lat, lon]) => [lat, lon] as LatLngTuple));
    map.fitBounds(bounds, {
      paddingTopLeft: [dockOpen ? 400 : 48, 84],
      paddingBottomRight: [64, 64],
      maxZoom: 16,
    });
  }, [dockOpen]);

  // Search places via Nominatim proxy
  const handlePlaceSearch = useCallback(
    async (e?: React.FormEvent) => {
      e?.preventDefault();
      const q = searchQuery.trim();
      if (!q) return;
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
          flyToPlace(top.lat, top.lon, 14);
        } else {
          showTransientError(`No OpenStreetMap matches for "${q}".`);
        }
      } catch {
        showTransientError('Network error reaching OpenStreetMap search.');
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
        } else if (mapRef.current && leafletRef.current) {
          const bounds = leafletRef.current.latLngBounds(
            places.map((p) => [p.lat, p.lon] as LatLngTuple)
          );
          mapRef.current.fitBounds(bounds, {
            paddingTopLeft: [dockOpen ? 390 : 48, 84],
            paddingBottomRight: [64, 64],
            maxZoom: 15,
          });
        }
      } catch {
        showTransientError('Could not reach Overpass nearby search.');
      } finally {
        setNearbyLoading(false);
      }
    },
    [activeCategory, mapCenter.lat, mapCenter.lon, dockOpen, showTransientError]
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
          flyToPlace(lat, lon, 15);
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
      if (!trimmed) {
        setWaypointSuggestions([]);
        return;
      }
      setActiveWaypointSearchId(wpId);
      setWaypointSearching(true);
      try {
        const resp = await fetch(
          `/api/maps/search?q=${encodeURIComponent(trimmed)}&limit=5&lat=${mapCenter.lat.toFixed(4)}&lon=${mapCenter.lon.toFixed(4)}`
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
      flyToPlace(place.lat, place.lon, 14);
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
        setComputedRoute(null);
        setActiveStepIndex(null);
        return;
      }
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
          setComputedRoute(null);
          return;
        }
        const route: ComputedRoute = {
          profile: data.profile,
          distanceMeters: data.distanceMeters,
          durationSeconds: data.durationSeconds,
          geometry: data.geometry,
          legs: data.legs || [],
          steps: data.steps || [],
        };
        setComputedRoute(route);
        setActiveStepIndex(null);
        if (route.geometry.length >= 2) {
          fitRouteBounds(route.geometry);
        }
      } catch {
        showTransientError('Network error contacting OpenStreetMap routing engine.');
      } finally {
        setRouteLoading(false);
      }
    },
    [fitRouteBounds, showTransientError]
  );

  // Auto-calculate route whenever resolved waypoints or travel mode change
  const resolvedKey = useMemo(
    () =>
      resolvedWaypoints
        .map((w) => `${w.lat?.toFixed(5)},${w.lon?.toFixed(5)}`)
        .join('|'),
    [resolvedWaypoints]
  );

  useEffect(() => {
    if (resolvedWaypoints.length >= 2) {
      void computeRoute(resolvedWaypoints, profile);
    } else {
      setComputedRoute(null);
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

    const content = [
      `# ${title}`,
      '',
      `- **Mode**: ${modeLabel} (OpenStreetMap / OSRM)`,
      `- **Total Distance**: ${formatDistance(computedRoute.distanceMeters)}`,
      `- **Estimated Time**: ${formatDuration(computedRoute.durationSeconds)}`,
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
  }, [computedRoute, resolvedWaypoints, onSaveTripToVault]);

  const handleClearRoute = () => {
    setWaypoints([
      { id: makeWaypointId(), query: '', label: '', lat: null, lon: null },
      { id: makeWaypointId(), query: '', label: '', lat: null, lon: null },
    ]);
    setComputedRoute(null);
    setActiveStepIndex(null);
    setPickingWaypointId(null);
    setActiveWaypointSearchId(null);
    setWaypointSuggestions([]);
  };

  const maxZoomForLayer = TILE_LAYERS[tileLayer].maxZoom;
  const canZoomIn = mapCenter.zoom < maxZoomForLayer;
  const canZoomOut = mapCenter.zoom > 2;

  const handleZoomIn = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.getZoom() < maxZoomForLayer) {
      map.zoomIn(1, { animate: true });
    }
  }, [maxZoomForLayer]);

  const handleZoomOut = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    if (map.getZoom() > 2) {
      map.zoomOut(1, { animate: true });
    }
  }, []);

  const handleResetZoom = useCallback(() => {
    mapRef.current?.setZoom(12, { animate: true });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleZoomIn, handleZoomOut]);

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

  // Sync live map state snapshot so J.A.R.V.I.S. always knows what is currently on the map
  useEffect(() => {
    updateMapsStateSnapshot({
      center: mapCenter,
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
    mapCenter,
    tileLayer,
    selectedPlace,
    computedRoute,
    resolvedWaypoints,
    trackedPoints,
    trackedMetrics.totalMeters,
  ]);

  // Subscribe to J.A.R.V.I.S. live Maps commands (search, route planning, nearby POIs, route tracking, layers)
  useEffect(() => {
    if (!mapReady) return;
    return subscribeMapsCommands((cmd) => {
      if (cmd.type === 'show_place') {
        setSelectedPlace(cmd.place);
        if (cmd.results) setSearchResults(cmd.results);
        if (cmd.query !== undefined) setSearchQuery(cmd.query);
        setDockOpen(true);
        setDockTab('explore');
        flyToPlace(cmd.place.lat, cmd.place.lon, cmd.zoom ?? 14);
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
          setComputedRoute(cmd.route);
          setActiveStepIndex(null);
          if (cmd.route.geometry.length >= 2) {
            fitRouteBounds(cmd.route.geometry);
          }
        }
        setDockOpen(true);
        setDockTab('route');
      } else if (cmd.type === 'show_nearby') {
        setActiveCategory(cmd.category);
        setNearbyPlaces(cmd.places);
        setDockOpen(true);
        setDockTab('explore');
        const map = mapRef.current;
        const L = leafletRef.current;
        if (map && L && cmd.places.length > 0) {
          const bounds = L.latLngBounds(cmd.places.map((p) => [p.lat, p.lon] as LatLngTuple));
          map.fitBounds(bounds, {
            paddingTopLeft: [390, 84],
            paddingBottomRight: [64, 64],
            maxZoom: 15,
          });
        } else if (cmd.center) {
          flyToPlace(cmd.center.lat, cmd.center.lon, 14);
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
        const map = mapRef.current;
        const L = leafletRef.current;
        if (map && L && incoming.length >= 2) {
          const bounds = L.latLngBounds(incoming.map((p) => [p.lat, p.lon] as LatLngTuple));
          map.fitBounds(bounds, {
            paddingTopLeft: [390, 84],
            paddingBottomRight: [64, 64],
            maxZoom: 15,
          });
        } else if (incoming.length === 1) {
          flyToPlace(incoming[0].lat, incoming[0].lon, 14);
        }
      } else if (cmd.type === 'set_layer') {
        setTileLayer(cmd.layer);
      } else if (cmd.type === 'fly_to') {
        flyToPlace(cmd.lat, cmd.lon, cmd.zoom ?? 14);
      }
    });
  }, [mapReady, flyToPlace, fitRouteBounds]);

  // Listen for Barehands Spatial Hand-Tracking map navigation events (pan, pinch-zoom, tap)
  useEffect(() => {
    if (!mapReady) return;
    const onBarehandsMap = (ev: Event) => {
      const map = mapRef.current;
      if (!map) return;
      const detail = (ev as CustomEvent<{
        type: 'pan' | 'zoom' | 'tap';
        dx?: number;
        dy?: number;
        delta?: number;
        clientX?: number;
        clientY?: number;
      }>).detail;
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
        const maxZ = TILE_LAYERS[tileLayer]?.maxZoom ?? 19;
        const curZ = map.getZoom();
        const nextZ = Math.max(2, Math.min(maxZ, curZ + delta));
        if (Math.abs(nextZ - curZ) < 0.002) return;

        const container = map.getContainer();
        const rect = container.getBoundingClientRect();
        if (typeof detail.clientX === 'number' && typeof detail.clientY === 'number') {
          const ptX = Math.max(0, Math.min(rect.width, detail.clientX - rect.left));
          const ptY = Math.max(0, Math.min(rect.height, detail.clientY - rect.top));
          try {
            const targetLatLng = map.containerPointToLatLng([ptX, ptY]);
            map.setZoomAround(targetLatLng, nextZ, { animate: false });
            return;
          } catch {
            // Fall through to standard center zoom
          }
        }
        map.setZoom(nextZ, { animate: false });
      } else if (detail.type === 'tap') {
        if (typeof detail.clientX !== 'number' || typeof detail.clientY !== 'number') return;
        const container = map.getContainer();
        const rect = container.getBoundingClientRect();
        const ptX = detail.clientX - rect.left;
        const ptY = detail.clientY - rect.top;
        if (ptX < 0 || ptX > rect.width || ptY < 0 || ptY > rect.height) return;
        try {
          const latlng = map.containerPointToLatLng([ptX, ptY]);
          map.fire('click', { latlng });
        } catch {
          // Ignore if map not ready
        }
      }
    };

    window.addEventListener('jarvis-barehands-map', onBarehandsMap);
    return () => window.removeEventListener('jarvis-barehands-map', onBarehandsMap);
  }, [mapReady, tileLayer]);

  const handleSaveTrackToVault = useCallback(async () => {
    if (trackedPoints.length < 2) return;
    const title = `Tracked Route (${trackedPoints.length} points · ${formatShortDistance(trackedMetrics.totalMeters)})`;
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
      `- **Total Tracked Distance**: ${formatDistance(trackedMetrics.totalMeters)}`,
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
      summary: `Tracked polyline · ${trackedPoints.length} markers · ${formatDistance(trackedMetrics.totalMeters)}`,
      tags: ['maps', 'track', 'polyline'],
    });
    setTrackSavedFlash(true);
    window.setTimeout(() => setTrackSavedFlash(false), 2400);
  }, [trackedPoints, trackedMetrics, onSaveTripToVault]);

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

  return (
    <div
      className={`jarvis-leaflet-container relative h-full w-full overflow-hidden bg-[#04070D] select-none ${
        tileLayer === 'dark' ? 'jarvis-osm-dark' : ''
      } ${
        pickingWaypointId || (dockTab === 'track' && isTrackingActive) ? 'cursor-crosshair' : ''
      }`}
    >
      {/* Full-Bleed Interactive Leaflet Canvas — keep className static so React never wipes Leaflet's DOM classes */}
      <div ref={mapContainerRef} className="h-full w-full" />

      {/* Live Route Tracker Floating Telemetry Pill (when Track mode is active) */}
      {dockTab === 'track' && !pickingWaypointId && (
        <div
          className={`pointer-events-auto absolute bottom-5 z-[440] -translate-x-1/2 transition-all ${
            dockOpen ? 'left-1/2 md:left-[calc(50%+196px)]' : 'left-1/2'
          }`}
        >
          <div className="jarvis-glass flex items-center gap-3 rounded-xl border-[var(--hud-accent)]/35 px-3.5 py-2 text-xs text-[#EEF4FC] shadow-2xl">
            <Ruler className="h-3.5 w-3.5 text-[var(--hud-accent)] shrink-0" />
            <span className="whitespace-nowrap font-medium">
              {isTrackingActive ? 'Click map to drop markers' : 'Tracking paused'}
            </span>
            <span className="h-3.5 w-px bg-white/[0.12]" />
            <span className="font-mono text-[11px] tabular-nums text-[var(--hud-accent)] whitespace-nowrap">
              {trackedPoints.length} pts · {formatDistance(trackedMetrics.totalMeters)}
            </span>
          </div>
        </div>
      )}

      {/* Picking-on-map floating guidance banner */}
      {pickingWaypointId && (
        <div className="pointer-events-auto absolute top-20 left-1/2 z-[450] -translate-x-1/2">
          <div className="jarvis-glass flex items-center gap-3 rounded-xl border-[var(--hud-accent)]/40 px-4 py-2 text-xs text-[#EEF4FC] shadow-2xl">
            <Crosshair className="h-3.5 w-3.5 text-[var(--hud-accent)] shrink-0" />
            <span className="whitespace-nowrap">Click anywhere on the map to set this stop</span>
            <button
              type="button"
              onClick={() => setPickingWaypointId(null)}
              className="rounded-md bg-white/[0.08] px-2 py-0.5 text-[11px] text-[#C6D5E6] hover:bg-white/[0.15] hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Transient error / notice banner */}
      {statusMessage && (
        <div className="pointer-events-auto absolute top-20 right-4 z-[450] max-w-sm">
          <div className="jarvis-glass flex items-center gap-2.5 rounded-xl border-amber-400/30 px-3.5 py-2.5 text-xs text-amber-100 shadow-2xl">
            <span className="flex-1 leading-snug">{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-amber-200/70 hover:text-white cursor-pointer"
              aria-label="Dismiss notice"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Left Collapsible Obsidian Control Dock */}
      {dockOpen ? (
        <aside className="absolute top-4 bottom-4 left-4 z-[400] flex w-[364px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl jarvis-glass border-white/[0.1] shadow-[0_24px_64px_rgba(0,0,0,0.75)]">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--hud-accent)]/30 bg-[var(--hud-accent)]/12 text-[var(--hud-accent)]">
                <Compass className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate font-display text-sm font-semibold tracking-tight text-[#F1F6FC]">
                  Maps & Route Planner
                </h1>
                <p className="truncate text-[11px] text-[#7E95AE]">
                  OpenStreetMap · Free & Open-Source
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDockOpen(false)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-[#8DA3BA] hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
              title="Collapse map panel"
              aria-label="Collapse map panel"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 border-b border-white/[0.07] p-2.5">
            <button
              type="button"
              onClick={() => setDockTab('explore')}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                dockTab === 'explore'
                  ? 'bg-[var(--hud-accent)]/16 text-white border border-[var(--hud-accent)]/35'
                  : 'text-[#8CA2B9] border border-transparent hover:bg-white/[0.04] hover:text-[#DCE8F5]'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              Explore
            </button>
            <button
              type="button"
              onClick={() => setDockTab('route')}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                dockTab === 'route'
                  ? 'bg-[var(--hud-accent)]/16 text-white border border-[var(--hud-accent)]/35'
                  : 'text-[#8CA2B9] border border-transparent hover:bg-white/[0.04] hover:text-[#DCE8F5]'
              }`}
            >
              <Route className="h-3.5 w-3.5" />
              Route
            </button>
            <button
              type="button"
              onClick={() => setDockTab('track')}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                dockTab === 'track'
                  ? 'bg-[var(--hud-accent)]/16 text-white border border-[var(--hud-accent)]/35'
                  : 'text-[#8CA2B9] border border-transparent hover:bg-white/[0.04] hover:text-[#DCE8F5]'
              }`}
            >
              <Ruler className="h-3.5 w-3.5" />
              Track
            </button>
          </div>

          {/* Scrollable Dock Body */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4">
            {dockTab === 'explore' ? (
              <>
                {/* Search Form */}
                <form onSubmit={(e) => void handlePlaceSearch(e)} className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#748BA3]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search address, city, or landmark…"
                    className="w-full rounded-xl border border-white/[0.1] bg-[#060C17]/90 py-2.5 pr-16 pl-9 text-xs text-[#EEF4FC] placeholder:text-[#657C94] focus:border-[var(--hud-accent)]/50 focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSearchResults([]);
                      }}
                      className="absolute top-1/2 right-10 -translate-y-1/2 rounded p-1 text-[#748BA3] hover:text-white cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={searchLoading || !searchQuery.trim()}
                    className="absolute top-1/2 right-1.5 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--hud-accent)]/20 text-[var(--hud-accent)] hover:bg-[var(--hud-accent)]/30 disabled:opacity-40 transition-colors cursor-pointer"
                    aria-label="Search OpenStreetMap"
                  >
                    {searchLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Navigation className="h-3.5 w-3.5" />
                    )}
                  </button>
                </form>

                {/* Nearby Category Grid */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#7D94AC]">
                      Nearby in View
                    </span>
                    {activeCategory && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCategory(null);
                          setNearbyPlaces([]);
                        }}
                        className="text-[11px] text-[var(--hud-accent)] hover:underline cursor-pointer"
                      >
                        Clear pins
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {NEARBY_CATEGORIES.map((cat) => {
                      const Icon = cat.icon;
                      const isActive = activeCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => void handleNearbyCategory(cat.id)}
                          disabled={nearbyLoading && isActive}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-medium whitespace-nowrap transition-all cursor-pointer ${
                            isActive
                              ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/16 text-white'
                              : 'border-white/[0.08] bg-white/[0.03] text-[#B1C3D7] hover:border-white/[0.16] hover:bg-white/[0.06] hover:text-white'
                          }`}
                        >
                          {nearbyLoading && isActive ? (
                            <Loader2 className="h-3 w-3 animate-spin text-[var(--hud-accent)]" />
                          ) : (
                            <Icon className="h-3 w-3 text-[var(--hud-accent)]" />
                          )}
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected / Dropped Pin Inspector */}
                {(selectedPlace || reverseLoading) && (
                  <div className="rounded-xl border border-[var(--hud-accent)]/30 bg-[#07101E]/90 p-3 space-y-2.5">
                    {reverseLoading ? (
                      <div className="flex items-center gap-2 py-2 text-xs text-[#9BB1C8]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--hud-accent)]" />
                        Resolving address on OpenStreetMap…
                      </div>
                    ) : (
                      selectedPlace && (
                        <>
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
                              <div className="mt-1.5 flex items-center gap-2 font-mono text-[10.5px] tabular-nums text-[#6E86A0]">
                                <span>
                                  {selectedPlace.lat.toFixed(5)}, {selectedPlace.lon.toFixed(5)}
                                </span>
                                {selectedPlace.openingHours && (
                                  <span className="truncate text-[#8FA8C2]">
                                    · {selectedPlace.openingHours}
                                  </span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedPlace(null)}
                              className="rounded-md p-1 text-[#7088A1] hover:bg-white/[0.06] hover:text-white cursor-pointer"
                              aria-label="Clear selected pin"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>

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
                              className="flex items-center justify-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/15 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[var(--hud-accent)]/25 whitespace-nowrap cursor-pointer"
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
                              Ask Assistant
                            </button>
                          </div>
                        </>
                      )
                    )}
                  </div>
                )}

                {/* Search Results List */}
                {searchResults.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#7D94AC]">
                      Search Results ({searchResults.length})
                    </div>
                    {searchResults.map((place) => (
                      <button
                        key={place.id}
                        type="button"
                        onClick={() => {
                          setSelectedPlace(place);
                          flyToPlace(place.lat, place.lon, 15);
                        }}
                        className="flex w-full items-start gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2 text-left hover:border-[var(--hud-accent)]/35 hover:bg-white/[0.05] transition-colors cursor-pointer"
                      >
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--hud-accent)]" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-[#ECF3FB]">{place.name}</div>
                          <div className="truncate text-[11px] text-[#7D93AA]">{place.displayName}</div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}

                {/* Nearby Places List */}
                {nearbyPlaces.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#7D94AC]">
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
                              flyToPlace(poi.lat, poi.lon, 16);
                            }}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="truncate text-xs font-medium text-[#ECF3FB]">{poi.name}</div>
                            <div className="truncate text-[11px] text-[#7D93AA]">{poi.displayName}</div>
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

                {/* Saved Pins */}
                {savedPins.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#7D94AC]">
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
                              flyToPlace(pin.lat, pin.lon, 15);
                            }}
                            className="min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <div className="truncate text-xs font-medium text-[#ECF3FB]">{pin.name}</div>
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

                {!selectedPlace && searchResults.length === 0 && nearbyPlaces.length === 0 && savedPins.length === 0 && (
                  <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3.5 text-xs leading-relaxed text-[#8399B0]">
                    Search for any address or landmark above, explore nearby places, or click anywhere on the map to drop a pin and plan a route.
                  </div>
                )}
              </>
            ) : dockTab === 'route' ? (
              /* Plan Route Tab */
              <>
                {/* Travel Profile Switcher */}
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
                            ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/16 text-white'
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
                    <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#7D94AC]">
                      Stops ({waypoints.length})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleLocateMe(true)}
                        className="rounded-md px-2 py-0.5 text-[11px] text-[var(--hud-accent)] hover:bg-white/[0.06] whitespace-nowrap cursor-pointer"
                        title="Use your GPS location as Stop A"
                      >
                        Use GPS
                      </button>
                      <button
                        type="button"
                        onClick={swapEndpoints}
                        className="flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-[#9BB1C8] hover:bg-white/[0.06] hover:text-white whitespace-nowrap cursor-pointer"
                        title="Reverse stop order"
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
                              onChange={(e) => {
                                const val = e.target.value;
                                setWaypoints((prev) =>
                                  prev.map((item) =>
                                    item.id === wp.id
                                      ? { ...item, query: val, lat: null, lon: null, label: '' }
                                      : item
                                  )
                                );
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  void searchWaypointSuggestions(wp.id, wp.query);
                                }
                              }}
                              placeholder={
                                idx === 0
                                  ? 'Origin (type & press Enter)…'
                                  : idx === waypoints.length - 1
                                  ? 'Destination (type & press Enter)…'
                                  : `Stop ${letter}…`
                              }
                              className="w-full rounded-lg border border-white/[0.1] bg-[#060C17]/90 py-1.5 pr-7 pl-2.5 text-xs text-[#EEF4FC] placeholder:text-[#60778F] focus:border-[var(--hud-accent)]/50 focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => void searchWaypointSuggestions(wp.id, wp.query)}
                              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-[#7B92A9] hover:text-[var(--hud-accent)] cursor-pointer"
                              title="Find matching places"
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

                        {/* Inline autocomplete suggestions for this waypoint */}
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

                  {/* Add stop & Clear buttons */}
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

                {/* Route Loading Indicator */}
                {routeLoading && (
                  <div className="flex items-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3 py-2.5 text-xs text-[#A9BED3]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--hud-accent)]" />
                    Computing open-source route via OSRM…
                  </div>
                )}

                {/* Computed Route Summary + Turn-by-Turn Directions */}
                {computedRoute && !routeLoading && (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-[var(--hud-accent)]/30 bg-[#07101E]/90 p-3 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="text-[10.5px] uppercase tracking-[0.08em] text-[#7890A8]">
                            Estimated Time
                          </div>
                          <div className="mt-0.5 font-display text-base font-semibold tabular-nums text-white">
                            {formatDuration(computedRoute.durationSeconds)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10.5px] uppercase tracking-[0.08em] text-[#7890A8]">
                            Distance
                          </div>
                          <div className="mt-0.5 font-display text-sm font-semibold tabular-nums text-[var(--hud-accent)]">
                            {formatDistance(computedRoute.distanceMeters)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1 border-t border-white/[0.06]">
                        <button
                          type="button"
                          onClick={() => void handleSaveTripToVault()}
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[var(--hud-accent)]/35 bg-[var(--hud-accent)]/15 px-3 py-1.5 text-xs font-medium text-white hover:bg-[var(--hud-accent)]/25 whitespace-nowrap cursor-pointer"
                        >
                          {tripSavedFlash ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-300" />
                              Saved to Vault
                            </>
                          ) : (
                            <>
                              <Save className="h-3.5 w-3.5" />
                              Save Trip to Vault
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => fitRouteBounds(computedRoute.geometry)}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.04] text-[#B8CAE0] hover:bg-white/[0.1] hover:text-white cursor-pointer"
                          title="Fit entire route in view"
                          aria-label="Fit entire route in view"
                        >
                          <Maximize2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Turn-by-Turn Steps */}
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#7D94AC]">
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
                                flyToPlace(step.location[0], step.location[1], 16);
                              }}
                              className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors cursor-pointer ${
                                isSelected
                                  ? 'border-[var(--hud-accent)]/45 bg-[var(--hud-accent)]/14 text-white'
                                  : 'border-white/[0.05] bg-white/[0.02] text-[#CFE0F0] hover:border-white/[0.12] hover:bg-white/[0.045]'
                              }`}
                            >
                              <span className="mt-0.5 font-mono text-[10.5px] tabular-nums text-[var(--hud-accent)] w-5 shrink-0">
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
                    Type an address and press Enter, or click the crosshair icon beside any stop to pick it directly on the map.
                  </div>
                )}
              </>
            ) : (
              <>
                {/* Dynamic Polyline Distance Telemetry Card */}
                <div className="rounded-xl border border-[var(--hud-accent)]/30 bg-[#07101E]/90 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[10.5px] uppercase tracking-[0.08em] text-[#7890A8]">
                        Tracked Polyline Distance
                      </div>
                      <div className="mt-0.5 font-display text-lg font-semibold tabular-nums text-white">
                        {formatDistance(trackedMetrics.totalMeters)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[10.5px] uppercase tracking-[0.08em] text-[#7890A8]">
                        Markers
                      </div>
                      <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[var(--hud-accent)]">
                        {trackedPoints.length}
                      </div>
                    </div>
                  </div>

                  {/* Tracker Controls */}
                  <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-white/[0.06]">
                    <button
                      type="button"
                      onClick={() => setIsTrackingActive((v) => !v)}
                      className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                        isTrackingActive
                          ? 'border-[var(--hud-accent)]/40 bg-[var(--hud-accent)]/16 text-white'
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
                            Save to Vault
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {/* Tracked Markers & Per-Leg Distances */}
                {trackedPoints.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-[#7D94AC]">
                        Tracked Markers ({trackedPoints.length})
                      </span>
                      {trackedPoints.length >= 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            const map = mapRef.current;
                            const L = leafletRef.current;
                            if (!map || !L) return;
                            const bounds = L.latLngBounds(
                              trackedPoints.map((p) => [p.lat, p.lon] as LatLngTuple)
                            );
                            map.fitBounds(bounds, {
                              paddingTopLeft: [390, 84],
                              paddingBottomRight: [64, 64],
                              maxZoom: 16,
                            });
                          }}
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
                              onClick={() => flyToPlace(pt.lat, pt.lon, 15)}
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
                    Click anywhere on the map to drop sequential markers. A glowing polyline connects each point and dynamically updates leg-by-leg and total distance as you click.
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
          className="jarvis-glass absolute top-4 left-4 z-[400] flex items-center gap-2 rounded-xl border-white/[0.12] px-3.5 py-2.5 text-xs font-medium text-[#EEF4FC] hover:border-[var(--hud-accent)]/45 transition-all shadow-xl cursor-pointer"
        >
          <Compass className="h-4 w-4 text-[var(--hud-accent)]" />
          <span>Maps & Planner</span>
          <ChevronRight className="h-3.5 w-3.5 text-[#8AA0B8]" />
        </button>
      )}

      {/* Top-Right Floating Map Layer Switcher */}
      <div className="absolute top-4 right-4 z-[400] flex flex-col items-end gap-2">
        <button
          type="button"
          onClick={() => setLayerMenuOpen((v) => !v)}
          className="jarvis-glass flex items-center gap-2 rounded-xl border-white/[0.12] px-3 py-2 text-xs font-medium text-[#E5EFFA] hover:border-[var(--hud-accent)]/45 transition-colors shadow-xl cursor-pointer"
        >
          <Layers className="h-3.5 w-3.5 text-[var(--hud-accent)]" />
          <span>{TILE_LAYERS[tileLayer].label}</span>
        </button>

        {layerMenuOpen && (
          <div className="jarvis-glass w-36 overflow-hidden rounded-xl border-white/[0.12] p-1 shadow-2xl">
            {(Object.keys(TILE_LAYERS) as TileLayerKey[]).map((key) => {
              const active = tileLayer === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setTileLayer(key);
                    setLayerMenuOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[var(--hud-accent)]/18 text-white font-medium'
                      : 'text-[#A6BCD2] hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <span>{TILE_LAYERS[key].label}</span>
                  {active && <Check className="h-3 w-3 text-[var(--hud-accent)]" />}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bottom-Right Custom Obsidian OpenStreetMap Zoom & GPS Controls */}
      <div className="absolute right-4 bottom-8 z-[400] flex flex-col items-end gap-2.5">
        {/* Custom Dark Obsidian Zoom-In / Zoom-Out Control */}
        <div
          role="group"
          aria-label="OpenStreetMap zoom controls"
          className="relative flex flex-col overflow-hidden rounded-2xl border border-white/[0.11] bg-[#050A13]/92 backdrop-blur-xl shadow-[0_14px_36px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)]"
        >
          <button
            type="button"
            onClick={handleZoomIn}
            disabled={!canZoomIn}
            className="group flex h-10 w-10 items-center justify-center text-[#DCE8F6] transition-all hover:bg-[var(--hud-accent)]/15 hover:text-[var(--hud-accent)] active:scale-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--hud-accent)]/60 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[#DCE8F6] cursor-pointer"
            title={`Zoom in (+)${!canZoomIn ? ' — Max zoom reached' : ''}`}
            aria-label="Zoom in"
          >
            <Plus className="h-4 w-4 stroke-[2.2]" />
          </button>

          <div className="mx-2 h-px bg-white/[0.08]" />

          <button
            type="button"
            onClick={handleResetZoom}
            className="flex h-7 w-10 items-center justify-center bg-black/35 font-mono text-[10px] font-medium tabular-nums tracking-tight text-[#8EA6BF] transition-colors hover:bg-white/[0.05] hover:text-white cursor-pointer"
            title="Current zoom level — click to reset to Z12"
            aria-label={`Current zoom level ${Math.round(mapCenter.zoom)}, click to reset zoom`}
          >
            Z{Math.round(mapCenter.zoom)}
          </button>

          <div className="mx-2 h-px bg-white/[0.08]" />

          <button
            type="button"
            onClick={handleZoomOut}
            disabled={!canZoomOut}
            className="group flex h-10 w-10 items-center justify-center text-[#DCE8F6] transition-all hover:bg-[var(--hud-accent)]/15 hover:text-[var(--hud-accent)] active:scale-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[var(--hud-accent)]/60 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[#DCE8F6] cursor-pointer"
            title={`Zoom out (-)${!canZoomOut ? ' — Min zoom reached' : ''}`}
            aria-label="Zoom out"
          >
            <Minus className="h-4 w-4 stroke-[2.2]" />
          </button>
        </div>

        {/* Dedicated Obsidian Locate Me Control */}
        <button
          type="button"
          onClick={() => handleLocateMe(false)}
          disabled={locating}
          className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/[0.11] bg-[#050A13]/92 text-[var(--hud-accent)] backdrop-blur-xl shadow-[0_12px_32px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.08)] transition-all hover:border-[var(--hud-accent)]/45 hover:bg-[var(--hud-accent)]/14 active:scale-95 disabled:opacity-50 cursor-pointer"
          title="Center on my location"
          aria-label="Center on my location"
        >
          {locating ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Crosshair className="h-4 w-4" />
          )}
        </button>

        {/* Live Coordinate Readout */}
        <div className="rounded-xl border border-white/[0.09] bg-[#050A13]/88 px-2.5 py-1 font-mono text-[10.5px] tabular-nums text-[#8EA6BF] backdrop-blur-xl shadow-lg">
          {mapCenter.lat.toFixed(4)}, {mapCenter.lon.toFixed(4)}
        </div>
      </div>
    </div>
  );
}
