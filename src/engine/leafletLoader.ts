export type LatLngTuple = [number, number];

export interface LeafletLatLng {
  lat: number;
  lng: number;
}

export interface LeafletMouseEvent {
  latlng: LeafletLatLng;
}

export interface LeafletDivIcon {
  readonly options: Record<string, unknown>;
}

export interface LeafletLayer {
  addTo(target: LeafletMap | LeafletLayerGroup): this;
  remove(): this;
}

export interface LeafletTileLayer extends LeafletLayer {}

export interface LeafletPolyline extends LeafletLayer {}

export interface LeafletMarker extends LeafletLayer {
  bindTooltip(content: string | HTMLElement, options?: Record<string, unknown>): this;
  on(event: string, handler: (...args: unknown[]) => void): this;
}

export interface LeafletLayerGroup extends LeafletLayer {
  clearLayers(): this;
}

export interface LeafletLatLngBounds {
  isValid?: () => boolean;
}

export interface LeafletMap {
  getCenter(): LeafletLatLng;
  getZoom(): number;
  getMinZoom?(): number;
  getMaxZoom?(): number;
  getContainer(): HTMLElement;
  panBy(offset: [number, number], options?: { animate?: boolean; duration?: number }): this;
  zoomIn(delta?: number, options?: { animate?: boolean }): this;
  zoomOut(delta?: number, options?: { animate?: boolean }): this;
  setZoom(zoom: number, options?: { animate?: boolean }): this;
  setZoomAround(latlng: LeafletLatLng | LatLngTuple, zoom: number, options?: { animate?: boolean }): this;
  containerPointToLatLng(point: [number, number]): LeafletLatLng;
  fire(type: string, data?: Record<string, unknown>): this;
  flyTo(latlng: LatLngTuple, zoom?: number, options?: { duration?: number }): this;
  fitBounds(
    bounds: LeafletLatLngBounds,
    options?: {
      paddingTopLeft?: [number, number];
      paddingBottomRight?: [number, number];
      maxZoom?: number;
    }
  ): this;
  on(event: 'moveend' | 'zoomend' | 'moveend zoomend', handler: () => void): this;
  on(event: 'click', handler: (e: LeafletMouseEvent) => void): this;
  removeLayer(layer: LeafletLayer): this;
  invalidateSize(): this;
  remove(): this;
}

export interface LeafletNamespace {
  map(
    element: HTMLElement,
    options?: {
      center?: LatLngTuple;
      zoom?: number;
      minZoom?: number;
      maxZoom?: number;
      zoomSnap?: number;
      zoomDelta?: number;
      zoomControl?: boolean;
      attributionControl?: boolean;
    }
  ): LeafletMap;
  tileLayer(
    urlTemplate: string,
    options?: {
      attribution?: string;
      maxZoom?: number;
      subdomains?: string | string[];
    }
  ): LeafletTileLayer;
  layerGroup(): LeafletLayerGroup;
  divIcon(options: {
    className?: string;
    iconSize?: [number, number];
    iconAnchor?: [number, number];
    html?: string;
  }): LeafletDivIcon;
  marker(
    latlng: LatLngTuple,
    options?: {
      icon?: LeafletDivIcon;
      zIndexOffset?: number;
    }
  ): LeafletMarker;
  polyline(
    latlngs: LatLngTuple[],
    options?: {
      color?: string;
      weight?: number;
      opacity?: number;
      lineCap?: string;
      lineJoin?: string;
      dashArray?: string;
    }
  ): LeafletPolyline;
  latLngBounds(latlngs: LatLngTuple[]): LeafletLatLngBounds;
}

declare global {
  interface Window {
    L?: LeafletNamespace;
  }
}

let leafletLoadPromise: Promise<LeafletNamespace> | null = null;

function ensureLeafletCss(): void {
  if (typeof document === 'undefined') return;
  const existing = document.querySelector('link[data-jarvis-leaflet-css], link[href*="/vendor/leaflet/leaflet.css"]');
  if (existing) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/vendor/leaflet/leaflet.css';
  link.setAttribute('data-jarvis-leaflet-css', '1');
  document.head.appendChild(link);
}

export function loadLeaflet(): Promise<LeafletNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Leaflet requires a browser environment.'));
  }
  ensureLeafletCss();
  if (window.L) {
    return Promise.resolve(window.L);
  }
  if (leafletLoadPromise) {
    return leafletLoadPromise;
  }

  leafletLoadPromise = new Promise<LeafletNamespace>((resolve, reject) => {
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src*="/vendor/leaflet/leaflet.js"]'
    );
    if (existingScript) {
      if (window.L) {
        resolve(window.L);
        return;
      }
      existingScript.addEventListener(
        'load',
        () => {
          if (window.L) resolve(window.L);
          else reject(new Error('Leaflet script loaded without exposing window.L'));
        },
        { once: true }
      );
      existingScript.addEventListener(
        'error',
        () => {
          leafletLoadPromise = null;
          reject(new Error('Failed to load /vendor/leaflet/leaflet.js'));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = '/vendor/leaflet/leaflet.js';
    script.async = true;
    script.onload = () => {
      if (window.L) {
        resolve(window.L);
      } else {
        leafletLoadPromise = null;
        reject(new Error('Leaflet loaded without exposing window.L'));
      }
    };
    script.onerror = () => {
      leafletLoadPromise = null;
      reject(new Error('Failed to load /vendor/leaflet/leaflet.js'));
    };
    document.head.appendChild(script);
  });

  return leafletLoadPromise;
}
