import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { Feature, FeatureCollection, LineString, Polygon } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  getOfflineRoadsGeoJson,
  OFFLINE_HIGHLANDS_GEOJSON,
  OFFLINE_LANDMASS_GEOJSON,
  ROAD_NODES,
} from '../data/indonesiaTouringData';
import { getCachedTile, putCachedTile } from '../services/offlineStorage';
import {
  GpsPositionState,
  PlannedRoute,
  PoiItem,
  RouteCorridorPowerPoint,
} from '../types/navigation';

interface VectorMapCanvasProps {
  darkMode: boolean;
  isOnline: boolean;
  forceOfflineMode: boolean;
  pois: PoiItem[];
  selectedPoi: PoiItem | null;
  onSelectPoi: (poi: PoiItem) => void;
  onMapTapPin: (lat: number, lng: number) => void;
  activeRoute: PlannedRoute | null;
  gps: GpsPositionState;
  isNavigating: boolean;
  showBatteryHalo: boolean;
  safeRangeKm: number;
  maxRangeKm: number;
  recenterSignal: number;
  tiltMode: boolean;
  customPin: { lat: number; lng: number } | null;
  showPoiLayer?: boolean;
  routePowerPoints?: RouteCorridorPowerPoint[];
  showRoutePowerPoints?: boolean;
  onSelectRoutePowerPoint?: (pt: RouteCorridorPowerPoint) => void;
}

function createCirclePolygon(
  lng: number,
  lat: number,
  radiusKm: number,
  steps = 64
): Feature<Polygon> {
  const coords: [number, number][] = [];
  const kmPerDegLat = 110.574;
  const kmPerDegLng = 111.32 * Math.cos((lat * Math.PI) / 180);

  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    const dx = (radiusKm * Math.cos(angle)) / kmPerDegLng;
    const dy = (radiusKm * Math.sin(angle)) / kmPerDegLat;
    coords.push([lng + dx, lat + dy]);
  }
  return {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: [coords] },
  };
}

function buildRouteSegmentsGeoJson(
  route: PlannedRoute | null
): FeatureCollection {
  if (!route || route.elevationProfile.length < 2) {
    return { type: 'FeatureCollection', features: [] };
  }

  const features: Feature[] = [];
  const samples = route.elevationProfile;

  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const curr = samples[i];
    const color =
      curr.segmentStatus === 'safe'
        ? '#10b981'
        : curr.segmentStatus === 'caution'
          ? '#f59e0b'
          : '#ef4444';

    features.push({
      type: 'Feature',
      properties: {
        status: curr.segmentStatus,
        color,
      },
      geometry: {
        type: 'LineString',
        coordinates: [
          [prev.lng, prev.lat],
          [curr.lng, curr.lat],
        ],
      },
    });
  }

  return { type: 'FeatureCollection', features };
}

function createSelfContainedVectorStyle(
  darkMode: boolean,
  enableOnlineTiles: boolean
): maplibregl.StyleSpecification {
  const bgOcean = darkMode ? '#09111e' : '#dbeafe';
  const landFill = darkMode ? '#141e2e' : '#f1f5f0';
  const landBorder = darkMode ? '#263449' : '#cbd5e1';
  const highlandFill = darkMode ? '#1b283b' : '#e2eadc';
  const roadCasing = darkMode ? '#0f172a' : '#ffffff';
  const roadArterial = darkMode ? '#38bdf8' : '#f59e0b';
  const roadMountain = darkMode ? '#34d399' : '#64748b';
  const roadLabelColor = darkMode ? '#e2e8f0' : '#1e293b';

  const sources: maplibregl.StyleSpecification['sources'] = {
    'offline-land': {
      type: 'geojson',
      data: OFFLINE_LANDMASS_GEOJSON,
    },
    'offline-highlands': {
      type: 'geojson',
      data: OFFLINE_HIGHLANDS_GEOJSON,
    },
    'offline-roads': {
      type: 'geojson',
      data: getOfflineRoadsGeoJson(),
    },
    'offline-cities': {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: ROAD_NODES.map((n) => ({
          type: 'Feature',
          properties: { name: n.name, elevationM: n.elevationM },
          geometry: { type: 'Point', coordinates: [n.lng, n.lat] },
        })),
      },
    },
    'battery-halo': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
    'active-route': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
    'route-markers': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
    'pois-source': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
    'route-power-source': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
    'gps-puck': {
      type: 'geojson',
      data: { type: 'FeatureCollection', features: [] },
    },
  };

  if (enableOnlineTiles) {
    sources['osm-vector'] = {
      type: 'vector',
      url: 'https://tiles.openfreemap.org/planet',
      attribution: '© OpenStreetMap · OpenFreeMap',
    };
  }

  const layers: maplibregl.LayerSpecification[] = [
    {
      id: 'ocean-bg',
      type: 'background',
      paint: { 'background-color': bgOcean },
    },
    {
      id: 'offline-land-fill',
      type: 'fill',
      source: 'offline-land',
      paint: {
        'fill-color': landFill,
        'fill-outline-color': landBorder,
      },
    },
    {
      id: 'offline-highland-fill',
      type: 'fill',
      source: 'offline-highlands',
      paint: {
        'fill-color': highlandFill,
        'fill-opacity': 0.72,
      },
    },
  ];

  if (enableOnlineTiles) {
    layers.push(
      {
        id: 'osm-water',
        type: 'fill',
        source: 'osm-vector',
        'source-layer': 'water',
        paint: { 'fill-color': darkMode ? '#0b1829' : '#bfdbfe' },
      },
      {
        id: 'osm-landcover',
        type: 'fill',
        source: 'osm-vector',
        'source-layer': 'landcover',
        paint: {
          'fill-color': darkMode ? '#162534' : '#e6f0e4',
          'fill-opacity': 0.55,
        },
      },
      {
        id: 'osm-park',
        type: 'fill',
        source: 'osm-vector',
        'source-layer': 'park',
        paint: {
          'fill-color': darkMode ? '#152c26' : '#dcfce7',
          'fill-opacity': 0.65,
        },
      },
      {
        id: 'osm-buildings',
        type: 'fill',
        source: 'osm-vector',
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-color': darkMode ? '#1e293b' : '#e2e8f0',
          'fill-opacity': 0.85,
        },
      },
      {
        id: 'osm-roads-minor',
        type: 'line',
        source: 'osm-vector',
        'source-layer': 'transportation',
        minzoom: 10,
        filter: ['in', 'class', 'minor', 'service', 'tertiary', 'secondary'],
        paint: {
          'line-color': darkMode ? '#293548' : '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 15, 4],
        },
      },
      {
        id: 'osm-roads-major',
        type: 'line',
        source: 'osm-vector',
        'source-layer': 'transportation',
        filter: ['in', 'class', 'primary', 'trunk', 'motorway'],
        paint: {
          'line-color': darkMode ? '#3b4d66' : '#fde68a',
          'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1, 14, 6],
        },
      }
    );
  }

  // Offline vector arterial & mountain touring road network (always visible)
  layers.push(
    {
      id: 'offline-roads-casing',
      type: 'line',
      source: 'offline-roads',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': roadCasing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 2.5, 13, 7],
        'line-opacity': 0.8,
      },
    },
    {
      id: 'offline-roads-line',
      type: 'line',
      source: 'offline-roads',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': [
          'match',
          ['get', 'roadClass'],
          'mountain',
          roadMountain,
          'coastal',
          '#0284c7',
          roadArterial,
        ],
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1.4, 13, 4],
        'line-opacity': 0.88,
      },
    },
    // Battery reach halo
    {
      id: 'battery-max-halo-fill',
      type: 'fill',
      source: 'battery-halo',
      filter: ['==', ['get', 'kind'], 'max'],
      paint: {
        'fill-color': '#f59e0b',
        'fill-opacity': darkMode ? 0.08 : 0.07,
      },
    },
    {
      id: 'battery-max-halo-line',
      type: 'line',
      source: 'battery-halo',
      filter: ['==', ['get', 'kind'], 'max'],
      paint: {
        'line-color': '#f59e0b',
        'line-width': 1.5,
        'line-dasharray': [4, 3],
        'line-opacity': 0.75,
      },
    },
    {
      id: 'battery-safe-halo-fill',
      type: 'fill',
      source: 'battery-halo',
      filter: ['==', ['get', 'kind'], 'safe'],
      paint: {
        'fill-color': '#10b981',
        'fill-opacity': darkMode ? 0.11 : 0.09,
      },
    },
    {
      id: 'battery-safe-halo-line',
      type: 'line',
      source: 'battery-halo',
      filter: ['==', ['get', 'kind'], 'safe'],
      paint: {
        'line-color': '#10b981',
        'line-width': 2,
        'line-opacity': 0.8,
      },
    },
    // Active Route casing & battery-colored segments
    {
      id: 'active-route-casing',
      type: 'line',
      source: 'active-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': darkMode ? '#020617' : '#ffffff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 7, 14, 11],
        'line-opacity': 0.95,
      },
    },
    {
      id: 'active-route-line',
      type: 'line',
      source: 'active-route',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 4.5, 14, 7.5],
      },
    },
    // City / Node vector labels
    {
      id: 'offline-city-dots',
      type: 'circle',
      source: 'offline-cities',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 2.5, 12, 4.5],
        'circle-color': darkMode ? '#94a3b8' : '#475569',
        'circle-stroke-width': 1.5,
        'circle-stroke-color': darkMode ? '#0f172a' : '#ffffff',
      },
    },
    {
      id: 'offline-city-labels',
      type: 'symbol',
      source: 'offline-cities',
      layout: {
        'text-field': ['get', 'name'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 6, 10, 12, 13],
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': roadLabelColor,
        'text-halo-color': darkMode ? '#0f172a' : '#ffffff',
        'text-halo-width': 1.5,
      },
    },
    // POI Vector Circles & Labels
    {
      id: 'pois-circles',
      type: 'circle',
      source: 'pois-source',
      paint: {
        'circle-radius': [
          'case',
          ['==', ['get', 'isSelected'], true],
          11,
          7.5,
        ],
        'circle-color': [
          'match',
          ['get', 'category'],
          'spklu',
          '#059669',
          'touring',
          '#2563eb',
          'rest_area',
          '#d97706',
          'bengkel_ev',
          '#7c3aed',
          '#475569',
        ],
        'circle-stroke-width': 2.5,
        'circle-stroke-color': '#ffffff',
      },
    },
    {
      id: 'pois-labels',
      type: 'symbol',
      source: 'pois-source',
      minzoom: 8.5,
      layout: {
        'text-field': ['get', 'name'],
        'text-size': 11,
        'text-offset': [0, 1.3],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': darkMode ? '#f8fafc' : '#0f172a',
        'text-halo-color': darkMode ? '#0f172a' : '#ffffff',
        'text-halo-width': 1.8,
      },
    },
    // Route Waypoint / Suggested Charge Stop pins
    {
      id: 'route-markers-circle',
      type: 'circle',
      source: 'route-markers',
      paint: {
        'circle-radius': 9,
        'circle-color': [
          'match',
          ['get', 'kind'],
          'origin',
          '#2563eb',
          'destination',
          '#dc2626',
          'charge',
          '#10b981',
          '#f59e0b',
        ],
        'circle-stroke-width': 3,
        'circle-stroke-color': '#ffffff',
      },
    },
    {
      id: 'route-markers-label',
      type: 'symbol',
      source: 'route-markers',
      layout: {
        'text-field': ['get', 'label'],
        'text-size': 11.5,
        'text-offset': [0, -1.4],
        'text-anchor': 'bottom',
      },
      paint: {
        'text-color': darkMode ? '#ffffff' : '#0f172a',
        'text-halo-color': darkMode ? '#0f172a' : '#ffffff',
        'text-halo-width': 2,
      },
    },
    // SPKLU / SPLU / Kantor PLN along active route
    {
      id: 'route-power-circles',
      type: 'circle',
      source: 'route-power-source',
      paint: {
        'circle-radius': 8.5,
        'circle-color': [
          'match',
          ['get', 'kind'],
          'spklu',
          '#059669',
          'splu',
          '#0d9488',
          '#d97706',
        ],
        'circle-stroke-width': 2.5,
        'circle-stroke-color': '#ffffff',
      },
    },
    {
      id: 'route-power-labels',
      type: 'symbol',
      source: 'route-power-source',
      layout: {
        'text-field': ['get', 'tag'],
        'text-size': 9.5,
        'text-offset': [0, 1.35],
        'text-anchor': 'top',
        'text-optional': true,
      },
      paint: {
        'text-color': darkMode ? '#f8fafc' : '#0f172a',
        'text-halo-color': darkMode ? '#0f172a' : '#ffffff',
        'text-halo-width': 1.5,
      },
    },
    // GPS Accuracy ring & live rider puck
    {
      id: 'gps-accuracy-ring',
      type: 'circle',
      source: 'gps-puck',
      paint: {
        'circle-radius': 22,
        'circle-color': '#2563eb',
        'circle-opacity': 0.18,
        'circle-stroke-width': 1,
        'circle-stroke-color': '#3b82f6',
        'circle-stroke-opacity': 0.5,
      },
    },
    {
      id: 'gps-puck-core',
      type: 'circle',
      source: 'gps-puck',
      paint: {
        'circle-radius': 8.5,
        'circle-color': '#2563eb',
        'circle-stroke-width': 3,
        'circle-stroke-color': '#ffffff',
      },
    },
  );

  return {
    version: 8,
    name: darkMode ? 'FoxRoute Night Touring Vector' : 'FoxRoute Daylight Vector',
    sources,
    layers,
  };
}

function checkWebGLSupport(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl') || canvas.getContext('experimental-webgl') || canvas.getContext('webgl2'))
    );
  } catch {
    return false;
  }
}

export const VectorMapCanvas: React.FC<VectorMapCanvasProps> = ({
  darkMode,
  isOnline,
  forceOfflineMode,
  pois,
  selectedPoi,
  onSelectPoi,
  onMapTapPin,
  activeRoute,
  gps,
  isNavigating,
  showBatteryHalo,
  safeRangeKm,
  maxRangeKm,
  recenterSignal,
  tiltMode,
  customPin,
  showPoiLayer = false,
  routePowerPoints = [],
  showRoutePowerPoints = true,
  onSelectRoutePowerPoint,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const routePowerPointsRef = useRef<RouteCorridorPowerPoint[]>(routePowerPoints);
  const onSelectRoutePowerRef = useRef(onSelectRoutePowerPoint);
  routePowerPointsRef.current = routePowerPoints;
  onSelectRoutePowerRef.current = onSelectRoutePowerPoint;
  const hasCenteredRealGpsRef = useRef(false);
  const [webglSupported] = useState(() => checkWebGLSupport());
  const [mapReady, setMapReady] = useState(false);

  const enableOnlineTiles = isOnline && !forceOfflineMode;

  // Configure MapLibre worker URL and IndexedDB tile cache protocol
  useEffect(() => {
    if (!webglSupported) return;
    maplibregl.setWorkerUrl(maplibreWorkerUrl);

    if ((window as unknown as { __foxProtocolReady?: boolean }).__foxProtocolReady) {
      return;
    }
    (window as unknown as { __foxProtocolReady?: boolean }).__foxProtocolReady = true;

    maplibregl.addProtocol('foxcache', async (params, abortController) => {
      const realUrl = params.url.replace(/^foxcache:\/\//, '');
      const cached = await getCachedTile(realUrl);
      if (cached) {
        return { data: cached };
      }
      const res = await globalThis.fetch(realUrl, {
        signal: abortController.signal,
      });
      if (!res.ok) {
        throw new Error(`Tile HTTP ${res.status}`);
      }
      const buf = await res.arrayBuffer();
      putCachedTile(realUrl, buf.slice(0)).catch(() => {});
      return { data: buf };
    });
  }, [webglSupported]);

  // Initialize MapLibre GL JS
  useEffect(() => {
    if (!webglSupported || !containerRef.current) return;
    maplibregl.setWorkerUrl(maplibreWorkerUrl);

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: createSelfContainedVectorStyle(darkMode, enableOnlineTiles),
      center: [gps.lng, gps.lat],
      zoom: 8.4,
      pitch: tiltMode ? 45 : 0,
      maxZoom: 17,
      minZoom: 4,
      attributionControl: { compact: true },
      transformRequest: (url, resourceType) => {
        if (resourceType === 'Tile' && url.includes('tiles.openfreemap.org')) {
          return { url: `foxcache://${url}` };
        }
        return { url };
      },
    });

    map.on('load', () => {
      setMapReady(true);
    });

    map.on('error', () => {
      // Suppress transient remote vector-tile network errors so local offline GeoJSON layers stay intact
    });

    map.on('click', 'pois-circles', (e: maplibregl.MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      const poiId = feat?.properties?.id;
      if (poiId) {
        const found = pois.find((p) => p.id === poiId);
        if (found) {
          onSelectPoi(found);
          return;
        }
      }
    });

    map.on('click', 'route-power-circles', (e: maplibregl.MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      const ptId = feat?.properties?.id;
      if (ptId) {
        const found = routePowerPointsRef.current.find((p) => p.id === ptId);
        if (found) {
          onSelectRoutePowerRef.current?.(found);
          return;
        }
      }
    });

    map.on('click', (e: maplibregl.MapMouseEvent) => {
      const features = map.queryRenderedFeatures(e.point, {
        layers: ['pois-circles', 'route-power-circles'],
      });
      if (features.length === 0) {
        onMapTapPin(e.lngLat.lat, e.lngLat.lng);
      }
    });

    map.on('mouseenter', 'pois-circles', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'pois-circles', () => {
      map.getCanvas().style.cursor = '';
    });
    map.on('mouseenter', 'route-power-circles', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'route-power-circles', () => {
      map.getCanvas().style.cursor = '';
    });

    mapRef.current = map;
    return () => {
      setMapReady(false);
      map.remove();
      mapRef.current = null;
    };
    // Re-init style cleanly when theme or online tile mode flips
  }, [webglSupported, darkMode, enableOnlineTiles]);

  // Sync POIs source (hidden by default and always hidden while navigating)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('pois-source') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    if (!showPoiLayer || isNavigating) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    src.setData({
      type: 'FeatureCollection',
      features: pois.map((p) => ({
        type: 'Feature',
        properties: {
          id: p.id,
          name: p.name,
          category: p.category,
          isSelected: selectedPoi?.id === p.id,
        },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      })),
    });
  }, [pois, selectedPoi, mapReady, showPoiLayer, isNavigating]);

  // Sync SPKLU / SPLU / Kantor PLN along active route
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('route-power-source') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    if (!activeRoute || !showRoutePowerPoints || routePowerPoints.length === 0) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    src.setData({
      type: 'FeatureCollection',
      features: routePowerPoints.map((pt) => ({
        type: 'Feature',
        properties: {
          id: pt.id,
          kind: pt.kind,
          tag: isNavigating
            ? ''
            : pt.kind === 'spklu'
              ? 'SPKLU'
              : pt.kind === 'splu'
                ? 'SPLU'
                : 'PLN',
        },
        geometry: { type: 'Point', coordinates: [pt.lng, pt.lat] },
      })),
    });
  }, [activeRoute, showRoutePowerPoints, routePowerPoints, isNavigating, mapReady]);

  // Sync GPS Puck
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('gps-puck') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { heading: gps.headingDeg ?? 0 },
          geometry: { type: 'Point', coordinates: [gps.lng, gps.lat] },
        },
      ],
    });
  }, [gps.lat, gps.lng, gps.headingDeg, mapReady]);

  // Sync Battery Reach Halo
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('battery-halo') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;

    if (!showBatteryHalo || isNavigating) {
      src.setData({ type: 'FeatureCollection', features: [] });
      return;
    }

    const safePoly = createCirclePolygon(gps.lng, gps.lat, Math.max(2, safeRangeKm));
    safePoly.properties = { kind: 'safe' };
    const maxPoly = createCirclePolygon(gps.lng, gps.lat, Math.max(4, maxRangeKm));
    maxPoly.properties = { kind: 'max' };

    src.setData({
      type: 'FeatureCollection',
      features: [maxPoly, safePoly],
    });
  }, [showBatteryHalo, safeRangeKm, maxRangeKm, gps.lat, gps.lng, mapReady]);

  // Sync Active Route & Waypoints + Suggested Charge Stops
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const routeSrc = map.getSource('active-route') as maplibregl.GeoJSONSource | undefined;
    const markerSrc = map.getSource('route-markers') as maplibregl.GeoJSONSource | undefined;
    if (!routeSrc || !markerSrc) return;

    routeSrc.setData(buildRouteSegmentsGeoJson(activeRoute));

    const markerFeatures: Feature[] = [];
    if (activeRoute) {
      activeRoute.waypoints.forEach((wp, idx) => {
        const isFirst = idx === 0;
        const isLast = idx === activeRoute.waypoints.length - 1;
        markerFeatures.push({
          type: 'Feature',
          properties: {
            kind: isFirst ? 'origin' : isLast ? 'destination' : 'waypoint',
            label: isNavigating ? '' : wp.name,
          },
          geometry: { type: 'Point', coordinates: [wp.lng, wp.lat] },
        });
      });

      if (showPoiLayer && !isNavigating) {
        activeRoute.suggestedChargingStops.forEach((stop) => {
          markerFeatures.push({
            type: 'Feature',
            properties: {
              kind: 'charge',
              label: `Cas: ${stop.poi.name} (${stop.chargeMinutes} mnt)`,
            },
            geometry: { type: 'Point', coordinates: [stop.poi.lng, stop.poi.lat] },
          });
        });
      }
    } else if (customPin) {
      markerFeatures.push({
        type: 'Feature',
        properties: { kind: 'destination', label: 'Titik Terpilih' },
        geometry: { type: 'Point', coordinates: [customPin.lng, customPin.lat] },
      });
    }

    markerSrc.setData({ type: 'FeatureCollection', features: markerFeatures });

    // Fit camera to active route when planning (not actively locked in turn-by-turn)
    if (activeRoute && activeRoute.coordinates.length >= 2 && !isNavigating) {
      const bounds = new maplibregl.LngLatBounds();
      activeRoute.coordinates.forEach((c) => bounds.extend(c));
      map.fitBounds(bounds, {
        padding: { top: 90, bottom: 260, left: 60, right: 60 },
        maxZoom: 12.5,
        duration: 650,
      });
    }
  }, [activeRoute, customPin, isNavigating, mapReady]);

  // Camera follow during navigation or recenter click
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (isNavigating) {
      map.easeTo({
        center: [gps.lng, gps.lat],
        zoom: 13.5,
        pitch: 48,
        bearing: gps.headingDeg ?? 0,
        duration: 700,
      });
    }
  }, [gps.lat, gps.lng, gps.headingDeg, isNavigating, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || recenterSignal === 0) return;
    map.flyTo({
      center: [gps.lng, gps.lat],
      zoom: isNavigating ? 14 : 11.5,
      pitch: tiltMode || isNavigating ? 45 : 0,
      bearing: isNavigating ? (gps.headingDeg ?? 0) : 0,
      duration: 600,
    });
  }, [recenterSignal, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.easeTo({ pitch: tiltMode || isNavigating ? 45 : 0, duration: 350 });
  }, [tiltMode, isNavigating, mapReady]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedPoi || isNavigating) return;
    map.flyTo({
      center: [selectedPoi.lng, selectedPoi.lat],
      zoom: Math.max(map.getZoom(), 11.2),
      duration: 500,
    });
  }, [selectedPoi?.id, mapReady]);

  // Automatically fly to the user's real GPS position on first real GPS fix
  useEffect(() => {
    const map = mapRef.current;
    if (
      !map ||
      !mapReady ||
      gps.source !== 'real-gps' ||
      hasCenteredRealGpsRef.current ||
      isNavigating
    ) {
      return;
    }
    hasCenteredRealGpsRef.current = true;
    map.flyTo({
      center: [gps.lng, gps.lat],
      zoom: 11.2,
      duration: 700,
    });
  }, [gps.source, gps.lat, gps.lng, mapReady, isNavigating]);

  // Fallback SVG Vector Renderer if headless environment lacks WebGL
  const svgFallbackProjection = useMemo(() => {
    let minLng = gps.lng - 1.8;
    let maxLng = gps.lng + 1.8;
    let minLat = gps.lat - 1.2;
    let maxLat = gps.lat + 1.2;

    if (activeRoute && activeRoute.coordinates.length >= 2) {
      const lngs = activeRoute.coordinates.map((c) => c[0]);
      const lats = activeRoute.coordinates.map((c) => c[1]);
      const rMinLng = Math.min(...lngs, gps.lng);
      const rMaxLng = Math.max(...lngs, gps.lng);
      const rMinLat = Math.min(...lats, gps.lat);
      const rMaxLat = Math.max(...lats, gps.lat);
      const padLng = Math.max(0.45, (rMaxLng - rMinLng) * 0.35);
      const padLat = Math.max(0.35, (rMaxLat - rMinLat) * 0.35);
      minLng = rMinLng - padLng;
      maxLng = rMaxLng + padLng;
      minLat = rMinLat - padLat;
      maxLat = rMaxLat + padLat;
    }

    const w = 1000;
    const h = 480;
    const project = ([lng, lat]: [number, number]): [number, number] => [
      ((lng - minLng) / Math.max(0.01, maxLng - minLng)) * w,
      h - ((lat - minLat) / Math.max(0.01, maxLat - minLat)) * h,
    ];
    return { w, h, project };
  }, [gps.lat, gps.lng, activeRoute]);

  if (!webglSupported) {
    const { w, h, project } = svgFallbackProjection;
    const roads = getOfflineRoadsGeoJson();
    return (
      <div
        className={`relative w-full h-full overflow-hidden ${darkMode ? 'bg-slate-950' : 'bg-blue-100'}`}
      >
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-full object-cover">
          {OFFLINE_LANDMASS_GEOJSON.features.map((f: Feature, i: number) => {
            const coords = (f.geometry as Polygon).coordinates[0] as [number, number][];
            const pts = coords.map((c) => project(c).join(',')).join(' ');
            return (
              <polygon
                key={i}
                points={pts}
                fill={darkMode ? '#1e293b' : '#f1f5f0'}
                stroke={darkMode ? '#334155' : '#cbd5e1'}
                strokeWidth="1.5"
              />
            );
          })}
          {roads.features.map((f: Feature, i: number) => {
            const coords = (f.geometry as LineString).coordinates as [number, number][];
            const pts = coords.map((c) => project(c).join(',')).join(' ');
            return (
              <polyline
                key={i}
                points={pts}
                fill="none"
                stroke={darkMode ? '#38bdf8' : '#f59e0b'}
                strokeWidth="2"
                strokeOpacity="0.7"
              />
            );
          })}
          {activeRoute && (
            <polyline
              points={activeRoute.coordinates.map((c) => project(c).join(',')).join(' ')}
              fill="none"
              stroke="#10b981"
              strokeWidth="4.5"
            />
          )}
          {showPoiLayer &&
            !isNavigating &&
            pois.map((p) => {
              const [cx, cy] = project([p.lng, p.lat]);
              return (
                <circle
                  key={p.id}
                  cx={cx}
                  cy={cy}
                  r={selectedPoi?.id === p.id ? 7 : 4.5}
                  fill={p.category === 'spklu' ? '#059669' : '#2563eb'}
                  stroke="#fff"
                  strokeWidth="1.5"
                  className="cursor-pointer"
                  onClick={() => onSelectPoi(p)}
                />
              );
            })}
        </svg>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full"
      aria-label="Peta Vektor Offline FoxRoute"
    />
  );
};
