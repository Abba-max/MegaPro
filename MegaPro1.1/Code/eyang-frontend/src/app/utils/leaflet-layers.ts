import * as L from 'leaflet';

export type MapLayerMode = 'cartographic' | 'satellite';

/** Shared Leaflet map options for silky-smooth panning, inertia, and zooming. */
export const SMOOTH_MAP_OPTIONS: L.MapOptions = {
  zoomAnimation: true,
  fadeAnimation: true,
  markerZoomAnimation: true,
  inertia: true,
  inertiaDeceleration: 2600,
  inertiaMaxSpeed: 1800,
  zoomSnap: 0.5,
  zoomDelta: 0.5,
  wheelPxPerZoomLevel: 90,
};

export interface MapTypeControlOptions {
  /** Initial layer mode. Defaults to 'cartographic'. */
  initialMode?: MapLayerMode;
  /** Leaflet control position. Defaults to 'bottomleft'. */
  position?: L.ControlPosition;
  /** Label for the cartographic (street map) button. */
  cartographicLabel?: string;
  /** Label for the satellite button. */
  satelliteLabel?: string;
  /** Optional callback fired whenever the active layer mode changes. */
  onChange?: (mode: MapLayerMode) => void;
}

export interface MapTypeController {
  getMode: () => MapLayerMode;
  setMode: (mode: MapLayerMode) => void;
}

/** Creates a free, API-key-free cartographic base layer (CARTO Voyager, with Esri fallback). */
export function createCartographicLayer(): L.TileLayer {
  const layer = L.tileLayer(
    'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    {
      attribution: '© OpenStreetMap contributors © CARTO',
      subdomains: 'abcd',
      maxZoom: 20,
      maxNativeZoom: 19,
    }
  );

  let switchedToFallback = false;
  layer.on('tileerror', () => {
    if (switchedToFallback) return;
    switchedToFallback = true;
    layer.setUrl(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}'
    );
  });

  return layer;
}

/** Creates an Esri World Imagery satellite layer with crisp place/boundary labels. */
export function createSatelliteLayer(): L.LayerGroup {
  const imagery = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    {
      attribution: 'Tiles © Esri — Esri, Maxar, Earthstar Geographics',
      maxZoom: 20,
      maxNativeZoom: 19,
    }
  );

  const labels = L.tileLayer(
    'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    {
      maxZoom: 20,
      maxNativeZoom: 19,
      opacity: 0.9,
    }
  );

  return L.layerGroup([imagery, labels]);
}

/**
 * Attaches cartographic & satellite base layers plus a simple, Google-Maps-style
 * two-option segmented switcher ("Plan" | "Satellite") to a Leaflet map instance.
 */
export function attachMapTypeControl(
  map: L.Map,
  options: MapTypeControlOptions = {}
): MapTypeController {
  let activeMode: MapLayerMode = options.initialMode ?? 'cartographic';
  const position: L.ControlPosition = options.position ?? 'bottomleft';
  const cartoLabel = options.cartographicLabel ?? 'Plan';
  const satLabel = options.satelliteLabel ?? 'Satellite';

  const cartographicLayer = createCartographicLayer();
  const satelliteLayer = createSatelliteLayer();

  const applyLayer = (mode: MapLayerMode): void => {
    if (mode === 'satellite') {
      if (map.hasLayer(cartographicLayer)) map.removeLayer(cartographicLayer);
      if (!map.hasLayer(satelliteLayer)) satelliteLayer.addTo(map);
    } else {
      if (map.hasLayer(satelliteLayer)) map.removeLayer(satelliteLayer);
      if (!map.hasLayer(cartographicLayer)) cartographicLayer.addTo(map);
    }
    activeMode = mode;
  };

  applyLayer(activeMode);

  let cartoBtn: HTMLButtonElement | null = null;
  let satBtn: HTMLButtonElement | null = null;

  const syncControlUi = (): void => {
    if (!cartoBtn || !satBtn) return;
    const isSat = activeMode === 'satellite';
    cartoBtn.classList.toggle('is-active', !isSat);
    satBtn.classList.toggle('is-active', isSat);
    cartoBtn.setAttribute('aria-pressed', String(!isSat));
    satBtn.setAttribute('aria-pressed', String(isSat));
  };

  const setMode = (mode: MapLayerMode): void => {
    if (mode === activeMode) return;
    applyLayer(mode);
    syncControlUi();
    options.onChange?.(activeMode);
  };

  const MapTypeControl = L.Control.extend({
    onAdd(): HTMLElement {
      const container = L.DomUtil.create('div', 'leaflet-control gmap-type-control');
      L.DomEvent.disableClickPropagation(container);
      L.DomEvent.disableScrollPropagation(container);

      const pill = L.DomUtil.create('div', 'gmap-type-pill', container);
      pill.setAttribute('role', 'group');
      pill.setAttribute('aria-label', `${cartoLabel} / ${satLabel}`);

      const makeBtn = (mode: MapLayerMode, labelText: string): HTMLButtonElement => {
        const btn = L.DomUtil.create('button', 'gmap-type-seg', pill) as HTMLButtonElement;
        btn.type = 'button';
        btn.title = labelText;
        btn.textContent = labelText;
        L.DomEvent.on(btn, 'click', (e: Event) => {
          L.DomEvent.stop(e);
          setMode(mode);
        });
        return btn;
      };

      cartoBtn = makeBtn('cartographic', cartoLabel);
      satBtn = makeBtn('satellite', satLabel);
      syncControlUi();

      return container;
    },
  });

  new MapTypeControl({ position }).addTo(map);

  return {
    getMode: () => activeMode,
    setMode,
  };
}
